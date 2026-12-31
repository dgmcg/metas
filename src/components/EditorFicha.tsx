import { useEffect, useMemo, useState } from "react";
import { supabase, mensagemErro } from "../lib/supabase";
import { carregarComponentes } from "../lib/catalogo";
import {
  CATEGORIAS, OPERADORES, POLARIDADES, TIPOS_REGRA, conferir, lerNumero, linhasRegra, novaFaixa, novoComponente,
  numeroBr, pontuar, pontosTexto, somaPontos, textoFaixa,
  type Categoria, type Componente, type Faixa, type Operador, type Polaridade, type TipoRegra, type Versao,
} from "../lib/fichas";
import { Aviso, Campo } from "./ui";

/** Campo numérico que aceita vírgula (1,66) e devolve número ou null. */
function Numero({ id, valor, onChange, rotulo }: { id: string; valor: number | null; onChange: (n: number | null) => void; rotulo: string }) {
  const [txt, setTxt] = useState(valor === null ? "" : numeroBr(valor));
  useEffect(() => {
    const atual = lerNumero(txt);
    if (atual !== valor) setTxt(valor === null ? "" : numeroBr(valor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  return (
    <input
      id={id}
      aria-label={rotulo}
      inputMode="decimal"
      className="mono num"
      value={txt}
      onChange={(e) => {
        setTxt(e.target.value);
        onChange(lerNumero(e.target.value));
      }}
    />
  );
}

const CAMPOS: { nome: keyof Versao; rotulo: string; linhas: number; ajuda?: string }[] = [
  { nome: "nome", rotulo: "Nome do indicador", linhas: 2 },
  { nome: "objetivo", rotulo: "Objetivo (especificação no quadro)", linhas: 2 },
  { nome: "conceituacao", rotulo: "Conceituação", linhas: 3 },
  { nome: "importancia", rotulo: "Importância", linhas: 4 },
  { nome: "metodo_calculo", rotulo: "Método de cálculo", linhas: 2, ajuda: "Ex.: Numerador / denominador x 100" },
  { nome: "numerador", rotulo: "Numerador (com critérios de inclusão e exclusão)", linhas: 6, ajuda: "Comece a linha com \"- \" para criar tópicos." },
  { nome: "denominador", rotulo: "Denominador (com critérios de inclusão e exclusão)", linhas: 6 },
  { nome: "fonte_dados", rotulo: "Fonte dos dados", linhas: 2, ajuda: "Ex.: SIH/SUS, prontuário eletrônico" },
  { nome: "fonte_verificacao", rotulo: "Fonte de verificação", linhas: 2, ajuda: "Ex.: SIMAS ou outra solução determinada pela SES/PE." },
  { nome: "observacoes", rotulo: "Observações e interpretações", linhas: 8 },
  { nome: "referencia_meta", rotulo: "Referência da meta", linhas: 2 },
  { nome: "referencias", rotulo: "Referências", linhas: 4 },
];

export default function EditorFicha({
  versao,
  componentes,
  categoria,
  tiposServico,
  onSalvo,
  onCancelar,
}: {
  versao: Versao;
  componentes: Componente[];
  categoria: Categoria;
  tiposServico: { id: string; nome: string }[];
  onSalvo: () => Promise<void>;
  onCancelar: () => void;
}) {
  const [v, setV] = useState<Versao>(versao);
  const [comps, setComps] = useState<Componente[]>(componentes.length ? componentes : categoria === "igq" ? [novoComponente(1)] : []);
  const [salvos, setSalvos] = useState<string[]>(componentes.map((c) => c.id!).filter(Boolean));
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const conf = useMemo(() => conferir(v, comps, categoria), [v, comps, categoria]);

  const set = <K extends keyof Versao>(k: K, x: Versao[K]) => {
    setOk(null);
    setV((o) => ({ ...o, [k]: x }));
  };
  const setComp = (i: number, mud: Partial<Componente>) => {
    setOk(null);
    setComps((cs) => cs.map((c, j) => (j === i ? { ...c, ...mud } : c)));
  };

  async function salvar() {
    setErro(null);
    setOk(null);
    setSalvando(true);
    try {
      const dados = {
        nome: v.nome, objetivo: v.objetivo, conceituacao: v.conceituacao, importancia: v.importancia,
        metodo_calculo: v.metodo_calculo, numerador: v.numerador, denominador: v.denominador,
        unidade_medida: v.unidade_medida, casas_decimais: v.casas_decimais, polaridade: v.polaridade,
        periodicidade: v.periodicidade, fonte_dados: v.fonte_dados, fonte_verificacao: v.fonte_verificacao,
        observacoes: v.observacoes, referencia_meta: v.referencia_meta, referencias: v.referencias,
        tipos_servico: v.tipos_servico, motivo_alteracao: v.motivo_alteracao || null, nota_interna: v.nota_interna || null,
      };
      const r = await supabase.from("ficha_versoes").update(dados).eq("id", v.id);
      if (r.error) throw r.error;

      // metas: remove as excluídas, atualiza as existentes, inclui as novas
      const manter = comps.filter((c) => c.id).map((c) => c.id!);
      const remover = salvos.filter((id) => !manter.includes(id));
      if (remover.length) {
        const d = await supabase.from("ficha_componentes").delete().in("id", remover);
        if (d.error) throw d.error;
      }
      for (const [i, c] of comps.entries()) {
        const linha = {
          versao_id: v.id, ordem: i + 1, rotulo: c.rotulo, tipo_regra: c.tipo_regra,
          operador: c.tipo_regra === "tudo_ou_nada" ? c.operador : null,
          valor: c.tipo_regra === "tudo_ou_nada" ? c.valor : null,
          faixas: c.tipo_regra === "faixas" ? c.faixas : [],
          pontos_max: c.pontos_max, meta_texto: c.meta_texto,
        };
        const q = c.id
          ? await supabase.from("ficha_componentes").update(linha).eq("id", c.id)
          : await supabase.from("ficha_componentes").insert(linha);
        if (q.error) throw q.error;
      }
      // recarrega as metas para guardar os identificadores das que acabaram de ser incluídas
      const novas = await carregarComponentes([v.id]);
      setComps(novas[v.id] ?? []);
      setSalvos((novas[v.id] ?? []).map((c) => c.id!));
      setOk("Rascunho salvo.");
      await onSalvo();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="formulario editor-ficha">
      <div className="cab-form">
        <h2>Editando a versão {v.versao}</h2>
        <span className="nota">{CATEGORIAS[categoria]}</span>
      </div>

      {v.versao > 1 && (
        <Campo rotulo="O que mudou em relação à versão anterior? *" id="ed-motivo" ajuda="Fica registrado no histórico e aparece para quem aprova.">
          <textarea id="ed-motivo" rows={2} value={v.motivo_alteracao ?? ""} onChange={(e) => set("motivo_alteracao", e.target.value)} />
        </Campo>
      )}

      <fieldset className="secao-form">
        <legend>Ficha técnica</legend>
        {CAMPOS.map((c) => (
          <Campo key={c.nome} rotulo={c.rotulo} id={`ed-${c.nome}`} ajuda={c.ajuda}>
            <textarea id={`ed-${c.nome}`} rows={c.linhas} value={(v[c.nome] as string) ?? ""} onChange={(e) => set(c.nome, e.target.value as never)} />
          </Campo>
        ))}
        <div className="grade-campos">
          <Campo rotulo="Unidade de medida" id="ed-unidade" ajuda="Ex.: %, por 1.000 pacientes-dia, dias, Envio de relatório">
            <input id="ed-unidade" value={v.unidade_medida} onChange={(e) => set("unidade_medida", e.target.value)} />
          </Campo>
          <Campo rotulo="Resultado melhor quando" id="ed-pol">
            <select id="ed-pol" value={v.polaridade ?? ""} onChange={(e) => set("polaridade", (e.target.value || null) as Polaridade | null)}>
              <option value="">Selecione…</option>
              {(Object.keys(POLARIDADES) as Polaridade[]).map((p) => <option key={p} value={p}>{POLARIDADES[p]}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Periodicidade" id="ed-per">
            <input id="ed-per" value={v.periodicidade} onChange={(e) => set("periodicidade", e.target.value)} />
          </Campo>
          <Campo rotulo="Casas decimais do resultado" id="ed-casas">
            <select id="ed-casas" value={v.casas_decimais} onChange={(e) => set("casas_decimais", Number(e.target.value))}>
              {[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Campo>
        </div>
      </fieldset>

      <fieldset className="secao-form">
        <legend>Meta e pontuação</legend>
        {categoria !== "igq" && <p className="nota">Para indicadores fora do IGQ, a meta é opcional nesta fase.</p>}
        {comps.map((c, i) => (
          <EditorComponente
            key={i}
            indice={i}
            c={c}
            unidade={v.unidade_medida}
            varios={comps.length > 1}
            onChange={(m) => setComp(i, m)}
            onRemover={() => setComps((cs) => cs.filter((_, j) => j !== i))}
          />
        ))}
        <div className="linha-botoes">
          <button type="button" className="botao" onClick={() => setComps((cs) => [...cs, novoComponente(cs.length + 1)])}>
            Incluir outra meta neste indicador
          </button>
          <span className="nota">Use mais de uma meta quando cada parte pontua separado (ex.: LPP Grupo A e Grupo B). Total: {pontosTexto(somaPontos(comps))}.</span>
        </div>
      </fieldset>

      <fieldset className="secao-form">
        <legend>Onde se aplica</legend>
        <div className="lista-checks">
          {tiposServico.map((t) => (
            <label key={t.id} className="check">
              <input
                type="checkbox"
                checked={v.tipos_servico.includes(t.id)}
                onChange={(e) => set("tipos_servico", e.target.checked ? [...v.tipos_servico, t.id] : v.tipos_servico.filter((x) => x !== t.id))}
              />
              {t.nome}
            </label>
          ))}
        </div>
      </fieldset>

      <Campo rotulo="Nota interna (não sai no anexo)" id="ed-nota" ajuda="Pendências, dúvidas, divergências encontradas nos documentos.">
        <textarea id="ed-nota" rows={3} value={v.nota_interna ?? ""} onChange={(e) => set("nota_interna", e.target.value)} />
      </Campo>

      <Conferencia bloqueios={conf.bloqueios} avisos={conf.avisos} />

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      <div className="linha-botoes barra-fixa">
        <button className="botao primario" disabled={salvando} onClick={() => void salvar()}>
          {salvando ? "Salvando…" : "Salvar rascunho"}
        </button>
        <button className="botao-link" onClick={onCancelar}>Fechar sem salvar</button>
        <span className="nota">Salvar não envia para aprovação. Você pode salvar quantas vezes quiser.</span>
      </div>
    </div>
  );
}

export function Conferencia({ bloqueios, avisos }: { bloqueios: string[]; avisos: string[] }) {
  if (bloqueios.length === 0 && avisos.length === 0) {
    return <Aviso tipo="ok" titulo="Ficha pronta para enviar à aprovação." />;
  }
  return (
    <>
      {bloqueios.length > 0 && (
        <Aviso tipo="erro" titulo={`Falta resolver antes de enviar (${bloqueios.length})`}>
          <ul className="lista-compacta">{bloqueios.map((b) => <li key={b}>{b}</li>)}</ul>
        </Aviso>
      )}
      {avisos.length > 0 && (
        <Aviso tipo="alerta" titulo="Vale conferir">
          <ul className="lista-compacta">{avisos.map((b) => <li key={b}>{b}</li>)}</ul>
        </Aviso>
      )}
    </>
  );
}

function EditorComponente({
  indice, c, unidade, varios, onChange, onRemover,
}: {
  indice: number;
  c: Componente;
  unidade: string;
  varios: boolean;
  onChange: (m: Partial<Componente>) => void;
  onRemover: () => void;
}) {
  const p = `comp-${indice}`;
  const [teste, setTeste] = useState("");
  const valorTeste = lerNumero(teste);
  const resultado = c.tipo_regra === "envio" ? null : valorTeste === null ? undefined : pontuar(c, valorTeste);

  const setFaixa = (j: number, m: Partial<Faixa>) => onChange({ faixas: c.faixas.map((f, k) => (k === j ? { ...f, ...m } : f)) });

  function mudarTipo(t: TipoRegra) {
    const m: Partial<Componente> = { tipo_regra: t };
    if (t === "faixas" && c.faixas.length === 0) {
      m.faixas = [{ ...novaFaixa(), pontos: c.pontos_max }, { ...novaFaixa(), pontos: 0 }];
    }
    if (t === "tudo_ou_nada" && !c.operador) m.operador = "<=";
    onChange(m);
  }

  return (
    <div className="meta-editor">
      <div className="cab-form">
        <strong>{varios ? `Meta ${indice + 1}` : "Meta"}</strong>
        {varios && <button type="button" className="botao-link" onClick={onRemover}>Remover esta meta</button>}
      </div>
      <div className="grade-campos">
        {varios && (
          <Campo rotulo="Rótulo desta parte" id={`${p}-rot`} ajuda="Ex.: Grupo A (Braden ≥ 13), ASA 1">
            <input id={`${p}-rot`} value={c.rotulo} onChange={(e) => onChange({ rotulo: e.target.value })} />
          </Campo>
        )}
        <Campo rotulo="Forma de pontuar" id={`${p}-tipo`} ajuda={TIPOS_REGRA[c.tipo_regra].ajuda}>
          <select id={`${p}-tipo`} value={c.tipo_regra} onChange={(e) => mudarTipo(e.target.value as TipoRegra)}>
            {(Object.keys(TIPOS_REGRA) as TipoRegra[]).map((t) => <option key={t} value={t}>{TIPOS_REGRA[t].rotulo}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Pontuação máxima" id={`${p}-max`}>
          <Numero id={`${p}-max`} rotulo="Pontuação máxima" valor={c.pontos_max} onChange={(n) => onChange({ pontos_max: n })} />
        </Campo>
        {c.tipo_regra === "tudo_ou_nada" && (
          <Campo rotulo="Meta cumprida quando o resultado for" id={`${p}-op`}>
            <span className="linha-inline">
              <select id={`${p}-op`} value={c.operador ?? ""} onChange={(e) => onChange({ operador: e.target.value as Operador })}>
                {OPERADORES.map((o) => <option key={o.valor} value={o.valor}>{o.simbolo} {o.rotulo}</option>)}
              </select>
              <Numero id={`${p}-val`} rotulo="Valor da meta" valor={c.valor} onChange={(n) => onChange({ valor: n })} />
            </span>
          </Campo>
        )}
      </div>

      {c.tipo_regra === "faixas" && (
        <div className="tabela-rolagem">
          <table className="dados faixas">
            <thead>
              <tr><th>De</th><th>Inclui o início?</th><th>Até</th><th>Inclui o fim?</th><th>Pontos</th><th>Leitura</th><th aria-label="Ações" /></tr>
            </thead>
            <tbody>
              {c.faixas.map((f, j) => (
                <tr key={j}>
                  <td><Numero id={`${p}-f${j}-de`} rotulo={`Faixa ${j + 1}: início (vazio = sem limite)`} valor={f.de} onChange={(n) => setFaixa(j, { de: n })} /></td>
                  <td><input type="checkbox" aria-label={`Faixa ${j + 1}: inclui o início`} checked={f.inclui_de} disabled={f.de === null} onChange={(e) => setFaixa(j, { inclui_de: e.target.checked })} /></td>
                  <td><Numero id={`${p}-f${j}-ate`} rotulo={`Faixa ${j + 1}: fim (vazio = sem limite)`} valor={f.ate} onChange={(n) => setFaixa(j, { ate: n })} /></td>
                  <td><input type="checkbox" aria-label={`Faixa ${j + 1}: inclui o fim`} checked={f.inclui_ate} disabled={f.ate === null} onChange={(e) => setFaixa(j, { inclui_ate: e.target.checked })} /></td>
                  <td><Numero id={`${p}-f${j}-pts`} rotulo={`Faixa ${j + 1}: pontos`} valor={f.pontos} onChange={(n) => setFaixa(j, { pontos: n })} /></td>
                  <td className="mono">{textoFaixa(f)}</td>
                  <td><button type="button" className="botao-link" onClick={() => onChange({ faixas: c.faixas.filter((_, k) => k !== j) })}>Remover</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="linha-botoes">
            <button type="button" className="botao" onClick={() => onChange({ faixas: [...c.faixas, novaFaixa()] })}>Incluir faixa</button>
            <span className="nota">Deixe "De" ou "Até" vazio para "sem limite". Ex.: "≤ 1,66" = De vazio, Até 1,66 incluído.</span>
          </div>
        </div>
      )}

      <Campo rotulo="Meta como sairá no anexo" id={`${p}-texto`} ajuda="Texto da coluna Meta do quadro.">
        <span className="linha-inline">
          <input id={`${p}-texto`} value={c.meta_texto} onChange={(e) => onChange({ meta_texto: e.target.value })} />
          <button
            type="button"
            className="botao"
            onClick={() => onChange({ meta_texto: linhasRegra(c, unidade)[0].replace(/:.*$/, "").trim() })}
            disabled={c.tipo_regra === "envio"}
          >
            Sugerir
          </button>
        </span>
      </Campo>

      {c.tipo_regra !== "envio" && (
        <div className="simulador">
          <label htmlFor={`${p}-teste`}>Teste: se o resultado for</label>
          <input id={`${p}-teste`} className="mono num" inputMode="decimal" value={teste} onChange={(e) => setTeste(e.target.value)} placeholder="ex.: 8,2" />
          <span>
            {resultado === undefined ? "" : resultado === null ? <strong className="texto-erro">nenhuma faixa cobre este valor</strong> : <strong>{pontosTexto(resultado)}</strong>}
          </span>
        </div>
      )}
    </div>
  );
}
