import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { competenciasRecentes, dataPorExtenso, nomeCompetencia } from "../lib/util";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

interface Data {
  id: string;
  data: string;
  descricao: string;
  abrangencia: "nacional" | "estadual" | "municipal" | "ponto_facultativo";
  status: "pendente" | "confirmado" | "descartado";
  fonte: string | null;
  url_fonte: string | null;
}

const ROTULO_ABR: Record<Data["abrangencia"], string> = {
  nacional: "Nacional",
  estadual: "Estadual (PE)",
  municipal: "Municipal (Recife)",
  ponto_facultativo: "Ponto facultativo",
};

export default function Calendario() {
  const { perfil } = useSessao();
  const admin = pode(perfil?.acessos ?? {}, "admin", "edicao");
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = useState(anoAtual);
  const [datas, setDatas] = useState<Data[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [incluindo, setIncluindo] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    const r = await supabase
      .from("calendario")
      .select("id, data, descricao, abrangencia, status, fonte, url_fonte")
      .gte("data", `${ano}-01-01`)
      .lte("data", `${ano}-12-31`)
      .order("data");
    if (r.error) return setErro(mensagemErro(r.error));
    setDatas(r.data as Data[]);
  }, [ano]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const pendentes = useMemo(() => (datas ?? []).filter((d) => d.status === "pendente"), [datas]);

  async function decidir(d: Data, status: "confirmado" | "descartado") {
    setErro(null);
    const r = await supabase.rpc("confirmar_data", { p_id: d.id, p_status: status });
    if (r.error) return setErro(mensagemErro(r.error));
    await carregar();
  }

  async function gerarBase() {
    setErro(null);
    setOk(null);
    const r = await supabase.rpc("gerar_calendario_base", { p_ano: ano });
    if (r.error) return setErro(mensagemErro(r.error));
    setOk(Number(r.data) > 0 ? `${r.data} data(s) incluída(s) para ${ano}.` : `O calendário-base de ${ano} já estava completo.`);
    await carregar();
  }

  return (
    <>
      <Cabecalho
        titulo="Calendário de prazos"
        sub="O relatório vence no dia 20 do mês seguinte à competência. Se o dia 20 não for dia útil na SES-PE, vale o próximo dia útil. Só datas confirmadas mudam o prazo."
      />

      <CalculadoraPrazo />

      <section className="painel">
        <div className="cab-tabela">
          <div className="linha-botoes">
            <label htmlFor="ano" className="nota">Ano</label>
            <select id="ano" value={ano} onChange={(e) => setAno(Number(e.target.value))}>
              {[anoAtual - 1, anoAtual, anoAtual + 1].map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
          {admin && (
            <div className="linha-botoes">
              <button className="botao" onClick={() => void gerarBase()}>Gerar calendário-base de {ano}</button>
              <button className="botao primario" onClick={() => setIncluindo(true)}>Incluir data</button>
            </div>
          )}
        </div>

        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {ok && <Aviso tipo="ok">{ok}</Aviso>}
        {admin && pendentes.length > 0 && (
          <Aviso tipo="alerta" titulo={`${pendentes.length} data(s) aguardando confirmação`}>
            Datas estaduais, municipais e pontos facultativos entram como pendentes. Confirme as que constam no Diário
            Oficial deste ano e descarte as que não valem. Pendentes não mudam prazo.
          </Aviso>
        )}
        {incluindo && admin && (
          <NovaData
            onFechar={() => setIncluindo(false)}
            onSalvo={async () => {
              setIncluindo(false);
              await carregar();
            }}
          />
        )}

        {!datas ? (
          <Carregando />
        ) : datas.length === 0 ? (
          <p className="nota">Nenhuma data para {ano}.{admin ? " Use “Gerar calendário-base” para começar." : ""}</p>
        ) : (
          <div className="tabela-rolagem">
            <table className="dados">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th>Tipo</th>
                  <th>Situação</th>
                  <th>Fonte</th>
                  {admin && <th aria-label="Ações" />}
                </tr>
              </thead>
              <tbody>
                {datas.map((d) => (
                  <tr key={d.id} className={d.status === "descartado" ? "apagada" : ""}>
                    <td className="mono">{dataPorExtenso(d.data)}</td>
                    <td>{d.descricao}</td>
                    <td>{ROTULO_ABR[d.abrangencia]}</td>
                    <td>
                      {d.status === "confirmado" && <Selo tipo="ok">Confirmada</Selo>}
                      {d.status === "pendente" && <Selo tipo="alerta">Pendente</Selo>}
                      {d.status === "descartado" && <Selo tipo="neutro">Descartada</Selo>}
                    </td>
                    <td>
                      {d.url_fonte ? (
                        <a href={d.url_fonte} target="_blank" rel="noreferrer">{d.fonte || "link"}</a>
                      ) : (
                        d.fonte || "—"
                      )}
                    </td>
                    {admin && (
                      <td className="acoes">
                        {d.status !== "confirmado" && (
                          <button className="botao-link" onClick={() => void decidir(d, "confirmado")}>Confirmar</button>
                        )}
                        {d.status !== "descartado" && (
                          <button className="botao-link" onClick={() => void decidir(d, "descartado")}>Descartar</button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="nota">A busca automática de pontos facultativos no Diário Oficial entra numa próxima etapa. Por enquanto, inclua-os aqui quando forem publicados.</p>
      </section>
    </>
  );
}

function CalculadoraPrazo() {
  const opcoes = useMemo(() => competenciasRecentes(13), []);
  const [comp, setComp] = useState(opcoes[1]);
  const [prazo, setPrazo] = useState<string | null>(null);

  useEffect(() => {
    setPrazo(null);
    supabase.rpc("prazo_relatorio", { p_competencia: comp }).then(({ data }) => setPrazo((data as string) ?? null));
  }, [comp]);

  return (
    <section className="faixa-prazo">
      <span className="eyebrow">Calcular prazo</span>
      <div className="linha-botoes">
        <label htmlFor="comp">Competência</label>
        <select id="comp" value={comp} onChange={(e) => setComp(e.target.value)}>
          {opcoes.map((c) => (
            <option key={c} value={c}>{nomeCompetencia(c)}</option>
          ))}
        </select>
      </div>
      <p>
        Prazo de entrega do relatório: <strong>{prazo ? dataPorExtenso(prazo) : "…"}</strong>
      </p>
    </section>
  );
}

function NovaData({ onFechar, onSalvo }: { onFechar: () => void; onSalvo: () => Promise<void> }) {
  const { perfil } = useSessao();
  const [data, setData] = useState("");
  const [descricao, setDescricao] = useState("");
  const [abrangencia, setAbrangencia] = useState<Data["abrangencia"]>("ponto_facultativo");
  const [fonte, setFonte] = useState("");
  const [url, setUrl] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const r = await supabase.from("calendario").insert({
      data,
      descricao,
      abrangencia,
      fonte: fonte || null,
      url_fonte: url || null,
      status: "confirmado",
      confirmado_por: perfil?.id,
      confirmado_em: new Date().toISOString(),
    });
    if (r.error) return setErro(mensagemErro(r.error));
    await onSalvo();
  }

  return (
    <form className="formulario destaque" onSubmit={salvar}>
      <h2>Incluir data</h2>
      <div className="grade-campos">
        <Campo rotulo="Data *" id="nd-data">
          <input id="nd-data" type="date" required value={data} onChange={(e) => setData(e.target.value)} />
        </Campo>
        <Campo rotulo="Descrição *" id="nd-desc">
          <input id="nd-desc" required value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: Véspera da Sexta-feira Santa" />
        </Campo>
        <Campo rotulo="Tipo" id="nd-abr">
          <select id="nd-abr" value={abrangencia} onChange={(e) => setAbrangencia(e.target.value as Data["abrangencia"])}>
            {Object.entries(ROTULO_ABR).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Fonte" id="nd-fonte" ajuda="Ex.: Decreto nº …, DOE de 25/03/2026">
          <input id="nd-fonte" value={fonte} onChange={(e) => setFonte(e.target.value)} />
        </Campo>
        <Campo rotulo="Link da publicação" id="nd-url">
          <input id="nd-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Campo>
      </div>
      <p className="nota">A data entra já confirmada e passa a mudar prazos imediatamente.</p>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <div className="linha-botoes">
        <button className="botao primario" type="submit">Salvar</button>
        <button type="button" className="botao-link" onClick={onFechar}>Cancelar</button>
      </div>
    </form>
  );
}
