// Grade de lançamento mensal do trimestre: produção, acompanhamento e qualidade.
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type ReactNode } from "react";
import { supabase, mensagemErro } from "../lib/supabase";
import { lerNumero, numeroBr } from "../lib/fichas";
import { MOTIVOS, calcularValor, nomeMes, numerosColados, pontosLancamento, producaoTrimestre, type Motivo, type Situacao } from "../lib/apuracao";
import { chaveResultado, type DadosTrimestre, type LinhaGrade } from "../lib/fiscalizacao";
import { formatar, mesesDe, resultadoDe } from "../lib/trimestre";
import { Aviso, Selo } from "./ui";

export interface Celula {
  id?: string;
  num: string;
  den: string;
  val: string;
  situacao: Situacao;
  motivo: Motivo | "";
  zera: boolean;
  just: string;
}

const vazia = (): Celula => ({ num: "", den: "", val: "", situacao: "apurado", motivo: "", zera: false, just: "" });
const txt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

type Campo = "num" | "den" | "val";

const SECOES: { tipo: LinhaGrade["tipo"][]; titulo: string; ajuda: string }[] = [
  { tipo: ["producao"], titulo: "Produção valorada", ajuda: "Produção do mês (SIMAS). Dá para colar uma coluna ou um bloco copiado da planilha: os números se espalham pelos meses e linhas." },
  { tipo: ["acompanhamento"], titulo: "Produção sem valoração financeira", ajuda: "Meta de envio da informação: marque se a unidade enviou." },
  { tipo: ["taxa", "envio"], titulo: "Indicadores de qualidade", ajuda: "Numerador e denominador: o sistema calcula o resultado e a pontuação pela ficha. Sem os dois, informe o resultado em “Situação e observações”." },
];

export default function Lancamento({ d, podeEditar, aoSalvar }: { d: DadosTrimestre; podeEditar: boolean; aoSalvar: () => Promise<void> }) {
  const meses = mesesDe(d);
  const inicial = useMemo(() => {
    const m: Record<string, Celula> = {};
    for (const l of d.linhas) {
      for (const mes of meses) {
        const p = l.porMes[mes];
        if (!p) continue;
        const r = resultadoDe(d, l, mes);
        const temRazao = r && r.numerador !== null && r.denominador !== null;
        m[chaveResultado(p.quadro_item_id, p.componente?.id ?? null, mes)] = r
          ? {
              id: r.id, num: txt(r.numerador), den: txt(r.denominador), val: temRazao ? "" : txt(r.valor),
              situacao: r.situacao, motivo: r.motivo ?? "", zera: r.condicao_zera, just: r.justificativa ?? "",
            }
          : vazia();
      }
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
  const [cel, setCel] = useState<Record<string, Celula>>(inicial);
  const [sujos, setSujos] = useState<Set<string>>(new Set());
  const sujosRef = useRef(sujos);
  sujosRef.current = sujos;
  // Dados recarregados: parte do que está gravado, mas mantém o que ainda não foi salvo.
  useEffect(() => {
    setCel((antes) => {
      const novo = { ...inicial };
      for (const k of sujosRef.current) if (antes[k]) novo[k] = { ...antes[k], id: inicial[k]?.id };
      return novo;
    });
  }, [inicial]);
  const [salvando, setSalvando] = useState(false);
  const [erros, setErros] = useState<string[]>([]);
  const [ok, setOk] = useState<string | null>(null);

  const chave = (l: LinhaGrade, mes: string) => {
    const p = l.porMes[mes];
    return p ? chaveResultado(p.quadro_item_id, p.componente?.id ?? null, mes) : null;
  };

  function mudar(k: string, parcial: Partial<Celula>) {
    setCel((c) => ({ ...c, [k]: { ...(c[k] ?? vazia()), ...parcial } }));
    setSujos((s) => new Set(s).add(k));
    setOk(null);
  }

  /** Colar um bloco (linhas × meses) a partir da célula atual. */
  function colar(e: ClipboardEvent<HTMLInputElement>, linhas: LinhaGrade[], i: number, j: number, campo: Campo) {
    const texto = e.clipboardData.getData("text");
    if (!/[\t\n;]/.test(texto.trim())) return;
    e.preventDefault();
    const blocos = texto.replace(/\r/g, "").trim().split("\n").map((r) => numerosColados(r.replace(/;/g, "\t")));
    const mudancas: Record<string, Partial<Celula>> = {};
    blocos.forEach((ns, di) => {
      const l = linhas[i + di];
      if (!l) return;
      ns.forEach((n, dj) => {
        const mes = meses[j + dj];
        const k = mes && chave(l, mes);
        if (k && n !== null) mudancas[k] = { [campo]: txt(n) };
      });
    });
    setCel((c) => {
      const novo = { ...c };
      for (const [k, p] of Object.entries(mudancas)) novo[k] = { ...(novo[k] ?? vazia()), ...p };
      return novo;
    });
    setSujos((s) => {
      const n = new Set(s);
      Object.keys(mudancas).forEach((k) => n.add(k));
      return n;
    });
  }

  function valorDe(l: LinhaGrade, c: Celula): number | null {
    const n = lerNumero(c.num);
    const de = lerNumero(c.den);
    if (n !== null && de !== null) return calcularValor(n, de, l.versao.unidade_medida);
    return lerNumero(c.val);
  }

  async function salvar() {
    setSalvando(true);
    setErros([]);
    setOk(null);
    const problemas: string[] = [];
    const feitos = new Set<string>();
    const tarefas: { k: string; fazer: () => PromiseLike<{ error: { message: string } | null }> }[] = [];
    for (const k of sujos) {
      const [quadro_item_id, comp, competencia] = k.split("|");
      const l = d.linhas.find((x) => meses.some((m) => chave(x, m) === k))!;
      const c = cel[k];
      const rotulo = `${l.nome} – ${nomeMes(competencia)}`;
      const n = lerNumero(c.num);
      const de = lerNumero(c.den);
      const v = lerNumero(c.val);
      const vazio = n === null && de === null && v === null && c.situacao === "apurado" && !c.zera;
      if ((c.num.trim() && n === null) || (c.den.trim() && de === null) || (c.val.trim() && v === null)) {
        problemas.push(`${rotulo}: número inválido.`);
        continue;
      }
      if ((n === null) !== (de === null)) {
        problemas.push(`${rotulo}: informe numerador e denominador juntos.`);
        continue;
      }
      if (c.situacao === "impossibilitado" && !c.motivo) {
        problemas.push(`${rotulo}: escolha o motivo do impossibilitado de análise.`);
        continue;
      }
      if (c.zera && !c.just.trim()) {
        problemas.push(`${rotulo}: explique por que a condição da ficha não foi atendida.`);
        continue;
      }
      if (vazio) {
        if (c.id) tarefas.push({ k, fazer: () => supabase.from("resultados").delete().eq("id", c.id!) });
        else feitos.add(k);
        continue;
      }
      const dados = {
        numerador: n, denominador: de, valor: n !== null && de !== null ? null : v,
        situacao: c.situacao, motivo: c.situacao === "impossibilitado" ? c.motivo : null,
        condicao_zera: c.zera, justificativa: c.just.trim() || null,
      };
      if (c.id) tarefas.push({ k, fazer: () => supabase.from("resultados").update(dados).eq("id", c.id!) });
      else tarefas.push({ k, fazer: () => supabase.from("resultados").insert({ ...dados, trimestre_id: d.t.id, competencia, quadro_item_id, componente_id: comp === "-" ? null : comp }) });
    }
    for (const t of tarefas) {
      const r = await t.fazer();
      if (r.error) {
        const l = d.linhas.find((x) => meses.some((m) => chave(x, m) === t.k));
        problemas.push(`${l?.nome ?? ""} – ${nomeMes(t.k.split("|")[2])}: ${mensagemErro(r.error)}`);
      } else feitos.add(t.k);
    }
    const restantes = new Set([...sujos].filter((k) => !feitos.has(k)));
    sujosRef.current = restantes;
    setSujos(restantes);
    await aoSalvar();
    setSalvando(false);
    setErros(problemas);
    if (feitos.size) setOk(`${feitos.size} lançamento(s) gravado(s).`);
  }

  const bloqueado = !podeEditar || salvando;

  function detalhes(l: LinhaGrade, k: string, c: Celula) {
    const producao = l.categoria === "quantitativo";
    const marcado = c.situacao !== "apurado" || c.zera || c.just;
    return (
      <details className="det-celula">
        <summary>{marcado ? "Situação ✱" : "Situação e observações"}</summary>
        <div className="det-corpo">
          <select aria-label="Situação" value={c.situacao} disabled={bloqueado} onChange={(e) => mudar(k, { situacao: e.target.value as Situacao })}>
            <option value="apurado">Apurado</option>
            <option value="impossibilitado">Impossibilitado de análise</option>
            {producao && <option value="suspenso">Análise suspensa (glosa SIA/SUS)</option>}
          </select>
          {c.situacao === "impossibilitado" && (
            <select aria-label="Motivo" value={c.motivo} disabled={bloqueado} onChange={(e) => mudar(k, { motivo: e.target.value as Motivo })}>
              <option value="">Motivo…</option>
              {Object.entries(MOTIVOS).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </select>
          )}
          {l.tipo === "taxa" && (
            <>
              <label className="mini">Resultado direto (sem numerador/denominador)
                <input inputMode="decimal" value={c.val} disabled={bloqueado} onChange={(e) => mudar(k, { val: e.target.value })} />
              </label>
              <label className="confirmar">
                <input type="checkbox" checked={c.zera} disabled={bloqueado} onChange={(e) => mudar(k, { zera: e.target.checked })} />
                Condição da ficha não atendida (zera)
              </label>
            </>
          )}
          <textarea rows={2} placeholder="Justificativa / observação" value={c.just} disabled={bloqueado} onChange={(e) => mudar(k, { just: e.target.value })} />
        </div>
      </details>
    );
  }

  function selo(c: Celula) {
    if (c.situacao === "impossibilitado") return <Selo tipo="erro">Impossibilitado</Selo>;
    if (c.situacao === "suspenso") return <Selo tipo="neutro">Suspenso</Selo>;
    if (c.zera) return <Selo tipo="erro">Condição zera</Selo>;
    return null;
  }

  return (
    <div className="lancamento">
      {SECOES.map((s) => {
        const linhas = d.linhas.filter((l) => s.tipo.includes(l.tipo));
        if (!linhas.length) return null;
        return (
          <section key={s.titulo} className="painel">
            <h2>{s.titulo}</h2>
            <p className="nota">{s.ajuda}</p>
            <div className="tabela-rolagem">
              <table className="grade-lanc">
                <thead>
                  <tr>
                    <th>Indicador</th>
                    {meses.map((m) => <th key={m}>{nomeMes(m, true)}</th>)}
                    <th>{s.tipo.includes("producao") ? "Trimestre" : "Regra"}</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l, i) => {
                    let fim: ReactNode = "";
                    if (l.tipo === "producao") {
                      const vals = meses.map((m) => {
                        const k = chave(l, m);
                        const c = k ? cel[k] : undefined;
                        if (!c || c.situacao === "suspenso") return null;
                        if (c.situacao === "impossibilitado") return 0;
                        return lerNumero(c.val);
                      });
                      const p = producaoTrimestre(l.item, vals);
                      fim = p.percentual === null ? "—" : (
                        <div className="resumo-celula">
                          <strong>{formatar(p.percentual)}%</strong>
                          <span className="lista-sub">repasse {formatar(p.pago)}% de {formatar(p.maximo)}%</span>
                          {p.cumprida ? <Selo tipo="ok">Meta cumprida</Selo> : <Selo tipo="alerta">Meta não cumprida</Selo>}
                          {p.excedente > 0 && <span className="lista-sub">excedente: {formatar(p.excedente, 0)}</span>}
                        </div>
                      );
                    } else if (l.componente) {
                      fim = <span className="lista-sub">{l.componente.meta_texto || "—"}{l.categoria === "igq" ? ` · até ${numeroBr(l.componente.pontos_max)} pts` : ""}</span>;
                    } else if (l.tipo === "acompanhamento") {
                      fim = <span className="lista-sub">Envio da informação</span>;
                    }
                    return (
                      <tr key={l.chave}>
                        <th scope="row">
                          <div>{l.nome}</div>
                          {l.tipo === "producao" && <div className="lista-sub">Meta mensal {numeroBr(l.item.meta_mensal)}{l.item.urgencia_emergencia ? " · urgência e emergência" : ""}</div>}
                          {l.tipo === "taxa" && <div className="lista-sub">{l.versao.unidade_medida}</div>}
                        </th>
                        {meses.map((m, j) => {
                          const k = chave(l, m);
                          if (!k) return <td key={m} className="fora">fora do quadro</td>;
                          const c = cel[k] ?? vazia();
                          const sujo = sujos.has(k);
                          if (l.tipo === "producao") {
                            return (
                              <td key={m} className={sujo ? "sujo" : ""}>
                                <input
                                  inputMode="decimal" aria-label={`${l.nome} ${nomeMes(m)}`} value={c.val} disabled={bloqueado || c.situacao !== "apurado"}
                                  onChange={(e) => mudar(k, { val: e.target.value })} onPaste={(e) => colar(e, linhas, i, j, "val")}
                                />
                                {selo(c)}
                                {detalhes(l, k, c)}
                              </td>
                            );
                          }
                          if (l.tipo === "acompanhamento" || l.tipo === "envio") {
                            const v = c.situacao === "impossibilitado" ? "imp" : c.val;
                            return (
                              <td key={m} className={sujo ? "sujo" : ""}>
                                <select
                                  aria-label={`${l.nome} ${nomeMes(m)}`} value={v} disabled={bloqueado}
                                  onChange={(e) => {
                                    const x = e.target.value;
                                    if (x === "imp") mudar(k, { situacao: "impossibilitado", val: "" });
                                    else mudar(k, { situacao: "apurado", motivo: "", val: x });
                                  }}
                                >
                                  <option value="">—</option>
                                  <option value="1">Enviado</option>
                                  <option value="0">Não enviado</option>
                                  <option value="imp">Impossibilitado de análise</option>
                                </select>
                                {c.situacao === "impossibilitado" && (
                                  <select aria-label="Motivo" value={c.motivo} disabled={bloqueado} onChange={(e) => mudar(k, { motivo: e.target.value as Motivo })}>
                                    <option value="">Motivo…</option>
                                    {Object.entries(MOTIVOS).map(([mv, r]) => <option key={mv} value={mv}>{r}</option>)}
                                  </select>
                                )}
                                {l.tipo === "envio" && l.componente && c.val !== "" && c.situacao === "apurado" && (
                                  <span className="lista-sub">{lerNumero(c.val)! >= 1 ? numeroBr(l.componente.pontos_max) : 0} pts</span>
                                )}
                              </td>
                            );
                          }
                          // taxa
                          const valor = valorDe(l, c);
                          const calc = l.componente
                            ? pontosLancamento(l.componente, { numerador: null, denominador: null, valor, situacao: c.situacao, motivo: null, condicao_zera: c.zera, justificativa: null }, l.versao.unidade_medida)
                            : null;
                          return (
                            <td key={m} className={sujo ? "sujo" : ""}>
                              <div className="par-num">
                                <input inputMode="decimal" placeholder="Numerador" aria-label={`${l.nome} ${nomeMes(m)} numerador`} value={c.num} disabled={bloqueado} onChange={(e) => mudar(k, { num: e.target.value })} onPaste={(e) => colar(e, linhas, i, j, "num")} />
                                <input inputMode="decimal" placeholder="Denominador" aria-label={`${l.nome} ${nomeMes(m)} denominador`} value={c.den} disabled={bloqueado} onChange={(e) => mudar(k, { den: e.target.value })} onPaste={(e) => colar(e, linhas, i, j, "den")} />
                              </div>
                              <div className="resultado-celula">
                                = {valor === null ? "—" : formatar(valor, l.versao.casas_decimais ?? 2)}
                                {calc && valor !== null && c.situacao === "apurado" && !c.zera && (
                                  l.categoria === "igq"
                                    ? <strong> · {numeroBr(calc.pontos)} pts</strong>
                                    : calc.cumprida ? <Selo tipo="ok">cumprida</Selo> : <Selo tipo="alerta">não cumprida</Selo>
                                )}
                              </div>
                              {selo(c)}
                              {detalhes(l, k, c)}
                            </td>
                          );
                        })}
                        <td>{fim}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      {podeEditar && (
        <div className="barra-salvar">
          <span>{sujos.size ? `${sujos.size} alteração(ões) não salva(s)` : "Tudo salvo"}</span>
          <button className="botao primario" disabled={!sujos.size || salvando} onClick={salvar}>
            {salvando ? "Salvando…" : "Salvar lançamentos"}
          </button>
        </div>
      )}
      {erros.length > 0 && (
        <Aviso tipo="erro" titulo="Alguns lançamentos não foram gravados">
          <ul>{erros.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </Aviso>
      )}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
    </div>
  );
}
