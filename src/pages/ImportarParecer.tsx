// Importação de pareceres CTAI antigos (PDF): lê as tabelas, liga cada bloco a uma linha
// do quadro do contrato, mostra a conferência e grava como lançamentos do trimestre.
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { carregarContratos, type ContratoResumo } from "../lib/contratos";
import { lerPdfComPosicoes } from "../lib/pdf";
import { MOTIVOS, nomeMes, rotuloTrimestre, type Motivo } from "../lib/apuracao";
import { carregarTrimestre, chaveResultado, type DadosTrimestre, type LinhaGrade } from "../lib/fiscalizacao";
import { lerBlocos, lerMetadados, propostas, sugerirAlvos, sugerirLeitura, type Bloco, type Leitura, type Pedaco } from "../lib/importacao";
import { formatar } from "../lib/trimestre";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

interface Lido {
  nome: string;
  paginas: number;
  hash: string;
  texto: string;
  pedacos: Pedaco[];
  semTexto: number;
}

const TIPOS: Record<LinhaGrade["tipo"], string> = {
  producao: "Produção valorada",
  acompanhamento: "Produção sem valoração",
  taxa: "Qualidade",
  envio: "Qualidade (envio)",
};

const soDigitos = (s: string) => s.replace(/[^\d/]/g, "").replace(/^0+/, "");

export default function ImportarParecer() {
  const navegar = useNavigate();
  const [contratos, setContratos] = useState<ContratoResumo[] | null>(null);
  const [lido, setLido] = useState<Lido | null>(null);
  const [lendo, setLendo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [contratoId, setContratoId] = useState("");
  const [ano, setAno] = useState<number | "">("");
  const [tri, setTri] = useState<number | "">("");
  const [numero, setNumero] = useState("");
  const [linkSei, setLinkSei] = useState("");
  const [d, setD] = useState<DadosTrimestre | null>(null);
  const [preparando, setPreparando] = useState(false);

  useEffect(() => {
    carregarContratos().then(setContratos).catch((e) => setErro(mensagemErro(e)));
  }, []);

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro(null);
    setD(null);
    setLido(null);
    setLendo("Lendo o PDF…");
    try {
      const r = await lerPdfComPosicoes(arquivo, (f, t) => setLendo(`Lendo página ${f} de ${t}…`));
      setLido({ nome: r.nome, paginas: r.paginas, hash: r.hash, texto: r.texto, pedacos: r.pedacos, semTexto: r.paginasSemTexto });
      const m = lerMetadados(r.pedacos.map((p) => p.s).join(" "));
      setNumero(m.numero ?? "");
      setAno(m.ano ?? "");
      setTri(m.trimestre ?? "");
      const c = m.contrato ? (contratos ?? []).find((x) => soDigitos(x.numero) === soDigitos(m.contrato!)) : undefined;
      setContratoId(c?.id ?? "");
    } catch (e) {
      setErro(`Não consegui ler este PDF: ${mensagemErro(e)}`);
    } finally {
      setLendo(null);
    }
  }

  async function continuar() {
    if (!contratoId || !ano || !tri) return setErro("Escolha o contrato, o ano e o trimestre.");
    setErro(null);
    setPreparando(true);
    try {
      const existente = await supabase.from("trimestres").select("id, status").eq("contrato_id", contratoId).eq("ano", ano).eq("trimestre", tri).maybeSingle();
      if (existente.error) throw existente.error;
      if (existente.data?.status === "validado") {
        setErro("Este trimestre já está validado. Para importar de novo, abra uma retificação na página do trimestre.");
        return;
      }
      const r = await supabase.rpc("abrir_trimestre", { p_contrato: contratoId, p_ano: ano, p_trimestre: tri });
      if (r.error) throw r.error;
      setD(await carregarTrimestre(r.data as string));
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setPreparando(false);
    }
  }

  if (!contratos && !erro) return <Carregando />;
  const contrato = contratos?.find((c) => c.id === contratoId);

  return (
    <>
      <p className="nota"><Link to="/fiscalizacao">← Fiscalização CTAI</Link></p>
      <Cabecalho
        titulo="Importar parecer CTAI em PDF"
        sub="Para trazer o histórico: o sistema lê as tabelas do parecer, liga cada indicador à linha do quadro do contrato e mostra a conferência antes de gravar. O PDF é lido no seu computador; guardamos o texto e a impressão digital do arquivo."
      />
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <section className="painel">
        <h2>1. Arquivo e trimestre</h2>
        <input type="file" accept="application/pdf,.pdf" aria-label="Escolher o PDF do parecer" disabled={!!lendo || preparando} onChange={(e) => void escolher(e.target.files?.[0])} />
        {lendo && <p className="nota">{lendo}</p>}
        {lido && (
          <>
            <p className="nota">{lido.nome} · {lido.paginas} página(s){lido.semTexto ? ` · ${lido.semTexto} página(s) sem texto (digitalizadas): essas não são lidas` : ""}</p>
            <div className="grade-form">
              <Campo rotulo="Contrato" id="imp-contrato" ajuda={contrato ? `${contrato.unidade?.nome ?? ""} · ${contrato.oss?.nome ?? ""}` : "Não achei o contrato pelo número do parecer: escolha."}>
                <select id="imp-contrato" value={contratoId} disabled={!!d} onChange={(e) => setContratoId(e.target.value)}>
                  <option value="">Escolha…</option>
                  {(contratos ?? []).map((c) => <option key={c.id} value={c.id}>{c.unidade?.sigla || c.unidade?.nome} · {c.numero}</option>)}
                </select>
              </Campo>
              <Campo rotulo="Ano" id="imp-ano">
                <input id="imp-ano" type="number" value={ano} disabled={!!d} onChange={(e) => setAno(e.target.value ? Number(e.target.value) : "")} />
              </Campo>
              <Campo rotulo="Trimestre" id="imp-tri">
                <select id="imp-tri" value={tri} disabled={!!d} onChange={(e) => setTri(e.target.value ? Number(e.target.value) : "")}>
                  <option value="">—</option>
                  {[1, 2, 3, 4].map((t) => <option key={t} value={t}>{t}º</option>)}
                </select>
              </Campo>
              <Campo rotulo="Número do parecer" id="imp-num">
                <input id="imp-num" value={numero} onChange={(e) => setNumero(e.target.value)} />
              </Campo>
              <Campo rotulo="Link do documento no SEI (opcional)" id="imp-link">
                <input id="imp-link" type="url" placeholder="https://sei.pe.gov.br/…" value={linkSei} onChange={(e) => setLinkSei(e.target.value)} />
              </Campo>
            </div>
            {!d && (
              <button className="botao primario" disabled={preparando || !contratoId || !ano || !tri} onClick={continuar}>
                {preparando ? "Preparando…" : "Continuar"}
              </button>
            )}
          </>
        )}
      </section>

      {d && lido && (
        <Ligacao
          d={d}
          lido={lido}
          numero={numero}
          linkSei={linkSei}
          aoConcluir={(msg) => navegar(`/fiscalizacao/${d.t.id}`, { state: { msg } })}
        />
      )}
    </>
  );
}

function Ligacao({ d, lido, numero, linkSei, aoConcluir }: { d: DadosTrimestre; lido: Lido; numero: string; linkSei: string; aoConcluir: (msg: string) => void }) {
  const meses = useMemo(() => [0, 1, 2].map((k) => `${d.t.ano}-${String((d.t.trimestre - 1) * 3 + 1 + k).padStart(2, "0")}-01`), [d]);
  const blocos = useMemo<Bloco[]>(() => {
    const todos = lerBlocos(lido.pedacos, d.t.ano);
    return todos
      .map((b) => {
        const manter = b.linhas.map((l) => meses.includes(l.competencia));
        return { ...b, linhas: b.linhas.filter((_, i) => manter[i]), colunas: b.colunas.map((c) => ({ ...c, valores: c.valores.filter((_, i) => manter[i]) })) };
      })
      .filter((b) => b.linhas.length > 0);
  }, [lido, d, meses]);

  const [alvos, setAlvos] = useState<Record<string, string | null>>(() => sugerirAlvos(blocos, d.linhas));
  const [leituras, setLeituras] = useState<Record<string, Leitura>>(() =>
    Object.fromEntries(blocos.map((b) => [b.id, sugerirLeitura(b, d.linhas.find((l) => l.chave === alvos[b.id]) ?? null)])),
  );
  const [motivo, setMotivo] = useState<Motivo | "">("");
  const [substituir, setSubstituir] = useState(true);
  const [gravando, setGravando] = useState(false);
  const [erros, setErros] = useState<string[]>([]);
  const [verTabelas, setVerTabelas] = useState(false);

  const linhaDe = (b: Bloco) => d.linhas.find((l) => l.chave === alvos[b.id]) ?? null;
  const usadas = new Set(Object.values(alvos).filter(Boolean));
  const semBloco = d.linhas.filter((l) => !usadas.has(l.chave));
  const temImpossibilitado = blocos.some((b) => alvos[b.id] && b.linhas.some((l) => l.impossibilitado));
  const visiveis = blocos.filter((b) => verTabelas || !b.quadro?.startsWith("T"));

  function trocarAlvo(b: Bloco, chave: string) {
    const novo = chave || null;
    setAlvos((a) => ({ ...a, [b.id]: novo }));
    setLeituras((l) => ({ ...l, [b.id]: sugerirLeitura(b, d.linhas.find((x) => x.chave === novo) ?? null) }));
  }
  const mudarLeitura = (b: Bloco, p: Partial<Leitura>) => setLeituras((l) => ({ ...l, [b.id]: { ...l[b.id], ...p } }));

  const todas = blocos.flatMap((b) => {
    const l = linhaDe(b);
    if (!l) return [];
    return propostas(b, l, leituras[b.id], motivo || null).map((p) => ({ b, l, p }));
  });
  const gravaveis = todas.filter(
    ({ p, l }) =>
      !!l.porMes[p.competencia] &&
      (p.alerta === null || /PDF/.test(p.alerta)) &&
      (p.valor !== null || p.numerador !== null || (p.situacao === "impossibilitado" && p.motivo !== null)),
  );
  const divergentes = todas.filter(({ p }) => p.alerta && /PDF/.test(p.alerta));
  const pendentes = todas.filter(({ p }) => p.alerta && !/PDF/.test(p.alerta) && p.alerta !== "não importado");

  async function gravar() {
    setGravando(true);
    setErros([]);
    const problemas: string[] = [];
    let feitos = 0;
    for (const { l, p } of gravaveis) {
      const pm = l.porMes[p.competencia]!;
      const k = chaveResultado(pm.quadro_item_id, pm.componente?.id ?? null, p.competencia);
      const existente = d.resultados.find((r) => chaveResultado(r.quadro_item_id, r.componente_id, r.competencia) === k);
      if (existente && !substituir) continue;
      const dados = {
        numerador: p.numerador, denominador: p.denominador, valor: p.numerador !== null ? null : p.valor,
        situacao: p.situacao, motivo: p.motivo, condicao_zera: false,
        justificativa: `Importado do Parecer CTAI ${numero || lido.nome}${p.alerta ? ` (conferir: ${p.alerta})` : ""}`,
      };
      const r = existente
        ? await supabase.from("resultados").update(dados).eq("id", existente.id!)
        : await supabase.from("resultados").insert({ ...dados, trimestre_id: d.t.id, competencia: p.competencia, quadro_item_id: pm.quadro_item_id, componente_id: pm.componente?.id ?? null });
      if (r.error) problemas.push(`${l.nome} – ${nomeMes(p.competencia)}: ${mensagemErro(r.error)}`);
      else feitos++;
    }
    const extraido = blocos.map((b) => ({ quadro: b.quadro, codigo: b.codigo, parte: b.parte, titulo: b.titulo, linhas: b.linhas, colunas: b.colunas, alvo: alvos[b.id], leitura: leituras[b.id] }));
    const ja = await supabase.from("pareceres_importados").select("id").eq("trimestre_id", d.t.id).eq("arquivo_hash", lido.hash).maybeSingle();
    const ins = ja.data ? { error: null } : await supabase.from("pareceres_importados").insert({
      trimestre_id: d.t.id, arquivo_nome: lido.nome, arquivo_hash: lido.hash, paginas: lido.paginas,
      numero_parecer: numero || null, link_sei: linkSei.trim() || null, texto: lido.texto, extraido,
    });
    if (ins.error && (ins.error as { code?: string }).code !== "23505") problemas.push(`Registro do parecer: ${mensagemErro(ins.error)}`);
    if (numero) {
      const t = await supabase.from("trimestres").update({ textos: { ...d.t.textos, numero_previsto: numero } }).eq("id", d.t.id);
      if (t.error) problemas.push(`Número do parecer: ${mensagemErro(t.error)}`);
    }
    setGravando(false);
    if (problemas.length) return setErros(problemas);
    aoConcluir(`${feitos} lançamento(s) importado(s) de ${lido.nome}. Confira na aba Conferência, complete o que faltar e valide.`);
  }

  if (d.linhas.length === 0) {
    return (
      <Aviso tipo="alerta" titulo="O contrato não tem quadro de indicadores para estes meses">
        Para importar pareceres antigos, cadastre no <Link to={`/acervo/${d.t.contrato_id}`}>Acervo</Link> o termo aditivo que valia na época e formalize o quadro de indicadores dele (com as fichas daquele período).
      </Aviso>
    );
  }

  return (
    <>
      <section className="painel">
        <h2>2. Conferir a leitura · {rotuloTrimestre(d.t.ano, d.t.trimestre)}</h2>
        <div className="fatos">
          <span className="fato">{blocos.length} tabela(s) de mês encontradas</span>
          <span className="fato">{blocos.filter((b) => alvos[b.id]).length} ligadas ao quadro</span>
          <span className="fato">{gravaveis.length} lançamento(s) prontos</span>
          {divergentes.length > 0 && <span className="fato">{divergentes.length} com diferença do PDF</span>}
          {pendentes.length > 0 && <span className="fato">{pendentes.length} para lançar à mão</span>}
        </div>
        {blocos.length === 0 && <Aviso tipo="alerta">Não encontrei tabelas com os meses deste trimestre. O PDF pode ser digitalizado (imagem) ou de outro período.</Aviso>}
        {semBloco.length > 0 && (
          <Aviso tipo="info" titulo={`${semBloco.length} linha(s) do quadro sem tabela ligada`}>
            {semBloco.map((l) => l.nome).join("; ")}. Ligue abaixo, se o parecer tiver, ou lance depois na página do trimestre.
          </Aviso>
        )}
        {temImpossibilitado && (
          <Campo rotulo="Motivo para os meses “Impossibilitado de análise”" id="imp-motivo" ajuda="O parecer explica o motivo no texto. Ele vale para todos os meses impossibilitados desta importação; ajuste um a um depois, se precisar.">
            <select id="imp-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value as Motivo)}>
              <option value="">Escolha…</option>
              {Object.entries(MOTIVOS).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </select>
          </Campo>
        )}
        <label className="confirmar">
          <input type="checkbox" checked={verTabelas} onChange={(e) => setVerTabelas(e.target.checked)} />
          Mostrar também as tabelas de apontamento de desconto (normalmente repetem os quadros)
        </label>
      </section>

      {visiveis.map((b) => {
        const l = linhaDe(b);
        const leitura = leituras[b.id];
        const ps = l ? propostas(b, l, leitura, motivo || null) : [];
        const opcCol = b.colunas.map((c, i) => (
          <option key={i} value={i}>{c.rotulo ? c.rotulo.slice(0, 40) : `coluna ${i + 1}`} · {c.valores.map((v) => (v === null ? "—" : v.toLocaleString("pt-BR"))).join(" / ")}</option>
        ));
        const selCol = (rotulo: string, campo: "colValor" | "colNum" | "colDen" | "colRes" | "colPontos") => (
          <label className="mini">{rotulo}
            <select value={leitura[campo] ?? ""} onChange={(e) => mudarLeitura(b, { [campo]: e.target.value === "" ? null : Number(e.target.value) })}>
              <option value="">—</option>
              {opcCol}
            </select>
          </label>
        );
        return (
          <section key={b.id} className={`painel bloco-imp${l ? "" : " sem-alvo"}`}>
            <div className="bloco-cab">
              <div>
                <span className="lista-sub">{b.quadro?.startsWith("T") ? `Tabela ${b.quadro.slice(1)}` : `Quadro ${b.quadro ?? "?"}`} · item {b.codigo || "s/n"}{b.parte > 1 ? ` (parte ${b.parte})` : ""}</span>
                <div className="bloco-titulo" title={b.titulo}>{b.titulo ? (b.titulo.length > 160 ? `${b.titulo.slice(0, 160)}…` : b.titulo) : "(sem título legível)"}</div>
              </div>
              <label className="mini">Linha do quadro
                <select aria-label={`Linha do quadro para o item ${b.codigo}`} value={alvos[b.id] ?? ""} onChange={(e) => trocarAlvo(b, e.target.value)}>
                  <option value="">— não importar —</option>
                  {(Object.keys(TIPOS) as LinhaGrade["tipo"][]).map((t) => {
                    const ls = d.linhas.filter((x) => x.tipo === t);
                    if (!ls.length) return null;
                    return (
                      <optgroup key={t} label={TIPOS[t]}>
                        {ls.map((x) => (
                          <option key={x.chave} value={x.chave}>
                            {x.nome}{usadas.has(x.chave) && alvos[b.id] !== x.chave ? " (já ligada)" : ""}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </label>
            </div>
            {l && (
              <>
                <div className="leitura">
                  <label className="mini">Como ler
                    <select value={leitura.modo} onChange={(e) => mudarLeitura(b, { modo: e.target.value as Leitura["modo"] })}>
                      <option value="valor">Um número (produção ou resultado)</option>
                      <option value="razao">Numerador ÷ denominador</option>
                      <option value="envio">Enviado / não enviado</option>
                      <option value="ignorar">Não importar</option>
                    </select>
                  </label>
                  {leitura.modo === "valor" && selCol("Número", "colValor")}
                  {leitura.modo === "razao" && <>{selCol("Numerador", "colNum")}{selCol("Denominador", "colDen")}</>}
                  {leitura.modo !== "ignorar" && leitura.modo !== "envio" && selCol("Resultado no PDF (conferir)", "colRes")}
                  {l.categoria === "igq" && selCol("Pontos no PDF (conferir)", "colPontos")}
                </div>
                <div className="tabela-rolagem">
                  <table className="dados">
                    <thead><tr><th>Mês</th><th>Lançamento</th><th>Resultado</th>{l.categoria === "igq" && <th>Pontos (ficha)</th>}<th>Conferência</th></tr></thead>
                    <tbody>
                      {ps.map((p) => (
                        <tr key={p.competencia}>
                          <td>{nomeMes(p.competencia, true)}</td>
                          <td>
                            {p.situacao === "impossibilitado" ? <Selo tipo="erro">Impossibilitado{p.motivo ? ` · ${MOTIVOS[p.motivo].toLowerCase()}` : ""}</Selo>
                              : p.numerador !== null ? `${formatar(p.numerador)} ÷ ${formatar(p.denominador)}`
                              : leitura.modo === "envio" && p.valor !== null ? (p.valor ? "Enviado" : "Não enviado")
                              : p.valor !== null ? formatar(p.valor) : "—"}
                          </td>
                          <td>{p.calculado === null ? "—" : formatar(p.calculado, l.versao.casas_decimais ?? 2)}{p.resPdf !== null && <span className="lista-sub"> (PDF {formatar(p.resPdf)})</span>}</td>
                          {l.categoria === "igq" && <td>{p.pontos ?? "—"}{p.pontosPdf !== null && <span className="lista-sub"> (PDF {p.pontosPdf})</span>}</td>}
                          <td>{p.alerta ? <Selo tipo={/PDF/.test(p.alerta) ? "alerta" : "neutro"}>{p.alerta}</Selo> : <Selo tipo="ok">confere</Selo>}{!l.porMes[p.competencia] && <Selo tipo="neutro">mês fora do quadro</Selo>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        );
      })}

      {blocos.length > 0 && (
        <section className="painel">
          <h2>3. Gravar</h2>
          <label className="confirmar">
            <input type="checkbox" checked={substituir} onChange={(e) => setSubstituir(e.target.checked)} />
            Substituir o que já estiver lançado nestes meses
          </label>
          {divergentes.length > 0 && (
            <Aviso tipo="alerta">
              {divergentes.length} mês(es) com resultado ou pontos diferentes do PDF. Em geral a ficha ou a unidade de medida do quadro não é a da época. Eles são gravados com a observação “conferir”; revise antes de validar.
            </Aviso>
          )}
          {temImpossibilitado && !motivo && <Aviso tipo="info">Sem motivo escolhido, os meses impossibilitados ficam para lançar à mão.</Aviso>}
          <button className="botao primario" disabled={gravando || gravaveis.length === 0} onClick={gravar}>
            {gravando ? "Gravando…" : `Gravar ${gravaveis.length} lançamento(s)`}
          </button>
          {erros.length > 0 && <Aviso tipo="erro" titulo="Nem tudo foi gravado"><ul>{erros.map((e, i) => <li key={i}>{e}</li>)}</ul></Aviso>}
        </section>
      )}
    </>
  );
}
