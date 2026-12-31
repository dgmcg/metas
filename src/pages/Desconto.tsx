import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { carregarContratos, type ContratoResumo } from "../lib/contratos";
import { nomesUsuarios } from "../lib/catalogo";
import { lerNumero } from "../lib/fichas";
import {
  DECISOES, EVENTOS, mesAno, normalizar, ORIGENS, PROXIMAS, reais, STATUS, carregarEventos,
  type Apontamento, type Decisao, type Evento, type TipoEvento,
} from "../lib/descontos";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

const hoje = () => new Date().toISOString().slice(0, 10);

export default function Desconto() {
  const { id } = useParams();
  const { perfil } = useSessao();
  const editor = pode(perfil?.acessos ?? {}, "descontos", "edicao");
  const [a, setA] = useState<Apontamento | null>(null);
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [contrato, setContrato] = useState<ContratoResumo | null>(null);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!id) return;
    try {
      const r = await supabase.from("apontamentos").select("*").eq("id", id).single();
      if (r.error) throw r.error;
      const ap = normalizar(r.data as Apontamento);
      const ev = await carregarEventos(id);
      setA(ap);
      setEventos(ev);
      setNomes(await nomesUsuarios(ev.map((e) => e.autor)));
      const cs = await carregarContratos();
      setContrato(cs.find((c) => c.id === ap.contrato_id) ?? null);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, [id]);
  useEffect(() => void carregar(), [carregar]);

  if (erro && !a) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!a) return <Carregando />;
  const m = a.memoria as Record<string, number | boolean | string | null | Record<string, number>>;
  const comp = m.compensacao as Record<string, number> | undefined;
  const fmt = (v: unknown, casas = 2) => (typeof v === "number" ? v.toLocaleString("pt-BR", { maximumFractionDigits: casas }) : "—");

  return (
    <>
      <p className="nota"><Link to="/descontos">← Descontos</Link></p>
      <Cabecalho titulo={a.descricao} sub={`${contrato?.unidade?.nome ?? ""} · Contrato ${contrato?.numero ?? ""} · ${a.id_externo ? "Histórico do AppSheet" : `Parecer CTAI ${a.numero_parecer ?? "—"}`} (${a.trimestre}º trimestre de ${a.ano})`}>
        <Selo tipo={STATUS[a.status].selo}>{STATUS[a.status].rotulo}</Selo>
      </Cabecalho>

      <div className="parecer-layout">
        <section className="painel">
          <h2>Memória de cálculo</h2>
          {a.id_externo ? (
            <dl className="memoria">
              <dt>Origem</dt><dd>Histórico importado do AppSheet ({String(m.grupo ?? "")}) · registro {String(m.registro ?? "")}, item {String(m.item ?? "")}</dd>
              <dt>Valor apontado</dt><dd>{reais(a.valor_calculado)}</dd>
              {m.decisao_planilha && <><dt>Decisão na planilha</dt><dd>{String(m.decisao_planilha)}</dd></>}
              {m.julgamento && <><dt>Julgamento</dt><dd className="texto-longo">{String(m.julgamento)}</dd></>}
              {m.prazo_compensacao && <><dt>Prazo de compensação</dt><dd>{mesAno(String(m.prazo_compensacao))}</dd></>}
              {m.parecer_arquivo && <><dt>Arquivo do parecer</dt><dd>{String(m.parecer_arquivo)}</dd></>}
              <dt>Valor atual</dt><dd><strong>{reais(a.valor_final)}</strong></dd>
            </dl>
          ) : (
          <dl className="memoria">
            <dt>Origem</dt><dd>{ORIGENS[a.origem]}</dd>
            {a.origem === "producao" && (
              <>
                <dt>Produção × meta</dt><dd>{fmt(m.producao, 0)} de {fmt(m.meta, 0)} ({fmt(m.percentual)}%){m.urgencia_emergencia ? " · urgência e emergência" : ""}</dd>
                <dt>Faixa</dt><dd>paga {fmt(m.pago)} de {fmt(m.maximo)} (faixa cheia a partir de {fmt(m.faixa_cheia_a_partir_de)}%)</dd>
              </>
            )}
            {a.origem === "igq" && <><dt>IGQ do mês</dt><dd>{fmt(m.pontos)} pontos · paga {fmt(m.pago)}% de {fmt(m.maximo)}%</dd></>}
            {a.origem === "indicador" && <><dt>Situação</dt><dd>{m.impossibilitado ? "Impossibilitado de análise" : "Meta não cumprida"}</dd></>}
            <dt>Desconto</dt><dd>{(a.percentual ?? 0).toLocaleString("pt-BR")} {a.origem === "producao" ? "ponto(s) percentual(is) do repasse" : "% do repasse do mês"}</dd>
            <dt>Base</dt><dd>{a.base_total === null ? <Selo tipo="alerta">falta cadastrar o repasse</Selo> : `${reais(a.base_total)} (${a.meses_base.map(mesAno).join(", ")})`}</dd>
            <dt>Valor calculado</dt><dd>{a.base_total === null ? "—" : `${reais(a.base_total)} × ${(a.percentual ?? 0).toLocaleString("pt-BR")}% = ${reais(a.valor_calculado)}`}</dd>
            {comp && <><dt>Compensação</dt><dd>{fmt(comp.excedente_usado, 0)} de produção excedente usada · produção ajustada {fmt(comp.percentual_ajustado)}% · desconto ajustado {fmt(comp.desconto_ajustado)} p.p.</dd></>}
            <dt>Valor atual</dt><dd><strong>{reais(a.valor_final)}</strong></dd>
          </dl>
          )}
          {a.compensavel && STATUS[a.status].aberto && (
            <Aviso tipo="info">Compensável até o {a.compensar_ate}º trimestre de {a.ano}. Se a unidade produzir acima de 115% da meta nesse período, o sistema abate sozinho quando o parecer for validado e os apontamentos gerados.</Aviso>
          )}
          {a.base_total === null && editor && <Aviso tipo="alerta">Cadastre o repasse em <Link to="/descontos/repasses">Repasses dos contratos</Link> e use “Recalcular valores”.</Aviso>}
          {!a.id_externo && <p className="nota">Regra aplicada: valor = soma do repasse mensal dos meses de referência (sem o rateio indireto, quando o contrato manda excluir) × percentual de desconto.</p>}
        </section>

        <section className="painel">
          <h2>Andamento</h2>
          <ol className="andamento">
            {eventos.map((e) => (
              <li key={e.id}>
                <div className="alerta-cab">
                  <strong>{e.tipo === "geracao" && a.id_externo ? "Importado do AppSheet" : EVENTOS[e.tipo]}</strong>
                  <span className="lista-sub">{e.data ? e.data.split("-").reverse().join("/") : ""}</span>
                </div>
                <div className="nota">
                  {e.decisao && <>{DECISOES[e.decisao]} · </>}
                  {e.documento_sei && <>{e.tipo === "geracao" ? "Parecer" : "SEI"} {e.documento_sei} · </>}
                  {e.competencia_aplicacao && <>repasse de {mesAno(e.competencia_aplicacao)} · </>}
                  {e.valor_resultante !== null && <>valor {reais(e.valor_resultante)} · </>}
                  {STATUS[e.status_depois].rotulo}
                </div>
                {e.observacao && <div className="nota">{e.observacao}</div>}
                <div className="lista-sub">{e.autor ? nomes[e.autor] ?? "" : "sistema"}</div>
              </li>
            ))}
          </ol>
          {editor && PROXIMAS[a.status].length > 0 && <ProximaEtapa key={a.status} a={a} aoRegistrar={carregar} />}
        </section>
      </div>
    </>
  );
}

function ProximaEtapa({ a, aoRegistrar }: { a: Apontamento; aoRegistrar: () => Promise<void> }) {
  const opcoes = PROXIMAS[a.status];
  const [tipo, setTipo] = useState<TipoEvento>(opcoes[0]);
  const [data, setData] = useState(hoje());
  const [sei, setSei] = useState("");
  const [decisao, setDecisao] = useState<Decisao | "">("");
  const [valor, setValor] = useState("");
  const [comp, setComp] = useState("");
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const pedeSei = ["notificacao", "decisao_defesa", "decisao_recurso", "aplicacao", "defesa", "recurso"].includes(tipo);
  const obrigaSei = ["notificacao", "decisao_defesa", "decisao_recurso", "aplicacao"].includes(tipo);

  async function registrar() {
    setErro(null);
    if (tipo === "cancelamento" && !window.confirm("Cancelar este apontamento? O registro fica no histórico.")) return;
    setOcupado(true);
    const r = await supabase.rpc("registrar_evento_desconto", {
      p_apontamento: a.id, p_tipo: tipo, p_data: data, p_documento_sei: sei || null,
      p_decisao: decisao || null, p_valor: decisao === "parcialmente_deferido" ? lerNumero(valor) : null,
      p_competencia: comp ? `${comp}-01` : null, p_observacao: obs || null,
    });
    setOcupado(false);
    if (r.error) return setErro(mensagemErro(r.error));
    setSei("");
    setDecisao("");
    setValor("");
    setObs("");
    await aoRegistrar();
  }

  return (
    <div className="painel-aprovacao">
      <strong>Registrar próxima etapa</strong>
      <Campo rotulo="Etapa" id="ev-tipo">
        <select id="ev-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoEvento)}>
          {opcoes.map((o) => <option key={o} value={o}>{o === "aplicacao" && a.status === "notificado" ? "Aplicado no repasse (sem defesa no prazo)" : EVENTOS[o]}</option>)}
        </select>
      </Campo>
      <Campo rotulo="Data" id="ev-data"><input id="ev-data" type="date" value={data} max={hoje()} onChange={(e) => setData(e.target.value)} /></Campo>
      {pedeSei && (
        <Campo rotulo={`Documento SEI${obrigaSei ? "" : " (opcional)"}`} id="ev-sei">
          <input id="ev-sei" value={sei} onChange={(e) => setSei(e.target.value)} placeholder="Número do documento" />
        </Campo>
      )}
      {(tipo === "decisao_defesa" || tipo === "decisao_recurso") && (
        <>
          <Campo rotulo="Decisão" id="ev-dec">
            <select id="ev-dec" value={decisao} onChange={(e) => setDecisao(e.target.value as Decisao)}>
              <option value="">Escolha…</option>
              {(Object.keys(DECISOES) as Decisao[]).map((d) => <option key={d} value={d}>{DECISOES[d]}</option>)}
            </select>
          </Campo>
          {decisao === "parcialmente_deferido" && (
            <Campo rotulo="Novo valor do desconto (R$)" id="ev-valor" ajuda={`Hoje: ${reais(a.valor_final)}`}>
              <input id="ev-valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
            </Campo>
          )}
        </>
      )}
      {tipo === "aplicacao" && (
        <Campo rotulo="Mês do repasse em que foi descontado" id="ev-comp">
          <input id="ev-comp" type="month" value={comp} onChange={(e) => setComp(e.target.value)} />
        </Campo>
      )}
      <Campo rotulo={tipo === "cancelamento" ? "Motivo do cancelamento" : a.status === "notificado" && tipo === "aplicacao" ? "Observação (obrigatória: prazo de defesa encerrado)" : "Observação (opcional)"} id="ev-obs">
        <textarea id="ev-obs" rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />
      </Campo>
      <button className={`botao ${tipo === "cancelamento" ? "perigo" : "primario"}`} disabled={ocupado} onClick={registrar}>
        {ocupado ? "Registrando…" : "Registrar"}
      </button>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
    </div>
  );
}
