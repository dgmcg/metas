import { useCallback, useEffect, useState, type FormEvent } from "react";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode, podeEditarCadastros } from "../lib/areas";
import { dataCurta } from "../lib/util";
import { Aviso, Cabecalho, Campo, Carregando } from "../components/ui";

type Linha = Record<string, unknown> & { id: string };

interface CampoDef {
  nome: string;
  rotulo: string;
  tipo?: "texto" | "data" | "opcoes" | "referencia" | "logico" | "longo";
  obrigatorio?: boolean;
  opcoes?: { valor: string; rotulo: string }[];
  referencia?: { tabela: string; rotulo: string };
  ajuda?: string;
  naLista?: boolean;
}

interface Aba {
  id: string;
  titulo: string;
  tabela: string;
  ordem: string;
  campos: CampoDef[];
}

const ABAS: Aba[] = [
  {
    id: "oss",
    titulo: "OSS",
    tabela: "oss",
    ordem: "nome",
    campos: [
      { nome: "nome", rotulo: "Nome", obrigatorio: true, naLista: true },
      { nome: "cnpj", rotulo: "CNPJ", naLista: true },
      { nome: "ativo", rotulo: "Ativa", tipo: "logico", naLista: true },
    ],
  },
  {
    id: "tipos",
    titulo: "Tipos de serviço",
    tabela: "tipos_servico",
    ordem: "nome",
    campos: [
      { nome: "nome", rotulo: "Nome", obrigatorio: true, naLista: true },
      { nome: "descricao", rotulo: "Descrição", naLista: true },
    ],
  },
  {
    id: "unidades",
    titulo: "Unidades e serviços",
    tabela: "unidades",
    ordem: "nome",
    campos: [
      { nome: "nome", rotulo: "Nome", obrigatorio: true, naLista: true },
      { nome: "sigla", rotulo: "Sigla", naLista: true },
      { nome: "tipo_servico_id", rotulo: "Tipo de serviço", tipo: "referencia", referencia: { tabela: "tipos_servico", rotulo: "nome" }, naLista: true },
      { nome: "municipio", rotulo: "Município", naLista: true },
      { nome: "cnes", rotulo: "CNES" },
      { nome: "ativo", rotulo: "Ativa", tipo: "logico", naLista: true },
    ],
  },
  {
    id: "contratos",
    titulo: "Contratos de gestão",
    tabela: "contratos",
    ordem: "numero",
    campos: [
      { nome: "numero", rotulo: "Número", obrigatorio: true, naLista: true, ajuda: "Ex.: 023/2022" },
      { nome: "unidade_id", rotulo: "Unidade", tipo: "referencia", referencia: { tabela: "unidades", rotulo: "nome" }, obrigatorio: true, naLista: true },
      { nome: "oss_id", rotulo: "OSS", tipo: "referencia", referencia: { tabela: "oss", rotulo: "nome" }, obrigatorio: true, naLista: true },
      {
        nome: "modelo",
        rotulo: "Modelo",
        tipo: "opcoes",
        opcoes: [
          { valor: "regular", rotulo: "Regular" },
          { valor: "emergencial", rotulo: "Emergencial" },
        ],
        naLista: true,
      },
      {
        nome: "regime_qualidade",
        rotulo: "Regime de qualidade",
        tipo: "opcoes",
        opcoes: [
          { valor: "por_indicador", rotulo: "Por indicador (modelo anterior)" },
          { valor: "igq", rotulo: "IGQ (0 a 100 pontos)" },
        ],
        naLista: true,
      },
      { nome: "data_assinatura", rotulo: "Assinatura", tipo: "data" },
      { nome: "vigencia_inicio", rotulo: "Vigência: início", tipo: "data" },
      { nome: "vigencia_fim", rotulo: "Vigência: fim", tipo: "data", naLista: true },
      { nome: "processo_sei", rotulo: "Processo SEI" },
      { nome: "observacoes", rotulo: "Observações", tipo: "longo" },
    ],
  },
];

export default function Cadastros() {
  const [aba, setAba] = useState(ABAS[0].id);
  const atual = ABAS.find((a) => a.id === aba)!;
  return (
    <>
      <Cabecalho titulo="Cadastros" sub="Base comum a todas as áreas: OSS, tipos de serviço, unidades e contratos." />
      <div className="abas" role="tablist">
        {ABAS.map((a) => (
          <button key={a.id} role="tab" aria-selected={a.id === aba} className={a.id === aba ? "ativa" : ""} onClick={() => setAba(a.id)}>
            {a.titulo}
          </button>
        ))}
      </div>
      <Tabela key={atual.id} aba={atual} />
    </>
  );
}

function Tabela({ aba }: { aba: Aba }) {
  const { perfil } = useSessao();
  const acessos = perfil?.acessos ?? {};
  const editar = podeEditarCadastros(acessos);
  const excluir = pode(acessos, "admin", "edicao");
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [refs, setRefs] = useState<Record<string, { id: string; rotulo: string }[]>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [emEdicao, setEmEdicao] = useState<Linha | "nova" | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    const r = await supabase.from(aba.tabela).select("*").order(aba.ordem);
    if (r.error) return setErro(mensagemErro(r.error));
    setLinhas(r.data as Linha[]);
    const novos: Record<string, { id: string; rotulo: string }[]> = {};
    for (const c of aba.campos.filter((x) => x.tipo === "referencia")) {
      const rr = await supabase.from(c.referencia!.tabela).select(`id, ${c.referencia!.rotulo}`).order(c.referencia!.rotulo);
      novos[c.nome] = ((rr.data ?? []) as unknown as Record<string, string>[]).map((x) => ({ id: x.id, rotulo: x[c.referencia!.rotulo] }));
    }
    setRefs(novos);
  }, [aba]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  function mostrar(c: CampoDef, v: unknown): string {
    if (v === null || v === undefined || v === "") return "—";
    if (c.tipo === "logico") return v ? "Sim" : "Não";
    if (c.tipo === "data") return dataCurta(String(v));
    if (c.tipo === "opcoes") return c.opcoes?.find((o) => o.valor === v)?.rotulo ?? String(v);
    if (c.tipo === "referencia") return refs[c.nome]?.find((r) => r.id === v)?.rotulo ?? "—";
    return String(v);
  }

  async function remover(l: Linha) {
    setErro(null);
    const r = await supabase.from(aba.tabela).delete().eq("id", l.id);
    if (r.error) {
      const fk = /foreign key|violates/i.test(r.error.message);
      return setErro(fk ? "Não dá para excluir: há registros ligados a este item." : mensagemErro(r.error));
    }
    setEmEdicao(null);
    await carregar();
  }

  const colunas = aba.campos.filter((c) => c.naLista);

  return (
    <section className="painel">
      <div className="cab-tabela">
        <span className="nota">{linhas ? `${linhas.length} registro(s)` : ""}</span>
        {editar && (
          <button className="botao primario" onClick={() => setEmEdicao("nova")}>
            Incluir
          </button>
        )}
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {emEdicao && (
        <Formulario
          aba={aba}
          refs={refs}
          linha={emEdicao === "nova" ? null : emEdicao}
          podeExcluir={excluir && emEdicao !== "nova"}
          onExcluir={(l) => void remover(l)}
          onFechar={() => setEmEdicao(null)}
          onSalvo={async () => {
            setEmEdicao(null);
            await carregar();
          }}
        />
      )}
      {!linhas ? (
        <Carregando />
      ) : linhas.length === 0 ? (
        <p className="nota">Nenhum registro ainda.{editar ? " Use Incluir para cadastrar o primeiro." : ""}</p>
      ) : (
        <div className="tabela-rolagem">
          <table className="dados">
            <thead>
              <tr>
                {colunas.map((c) => (
                  <th key={c.nome}>{c.rotulo}</th>
                ))}
                {editar && <th aria-label="Ações" />}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id}>
                  {colunas.map((c) => (
                    <td key={c.nome}>{mostrar(c, l[c.nome])}</td>
                  ))}
                  {editar && (
                    <td>
                      <button className="botao-link" onClick={() => setEmEdicao(l)}>
                        Editar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Formulario({
  aba,
  refs,
  linha,
  podeExcluir,
  onExcluir,
  onFechar,
  onSalvo,
}: {
  aba: Aba;
  refs: Record<string, { id: string; rotulo: string }[]>;
  linha: Linha | null;
  podeExcluir: boolean;
  onExcluir: (l: Linha) => void;
  onFechar: () => void;
  onSalvo: () => Promise<void>;
}) {
  const inicial: Record<string, unknown> = {};
  for (const c of aba.campos) {
    inicial[c.nome] = linha ? linha[c.nome] ?? "" : c.tipo === "logico" ? true : c.tipo === "opcoes" ? c.opcoes![0].valor : "";
  }
  const [valores, setValores] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    const dados: Record<string, unknown> = {};
    for (const c of aba.campos) {
      const v = valores[c.nome];
      dados[c.nome] = v === "" ? null : v;
    }
    const r = linha ? await supabase.from(aba.tabela).update(dados).eq("id", linha.id) : await supabase.from(aba.tabela).insert(dados);
    setEnviando(false);
    if (r.error) return setErro(mensagemErro(r.error));
    await onSalvo();
  }

  const pref = `f-${aba.id}`;
  return (
    <form className="formulario destaque" onSubmit={salvar}>
      <h2>{linha ? "Editar" : "Incluir"}: {aba.titulo}</h2>
      <div className="grade-campos">
        {aba.campos.map((c) => {
          const id = `${pref}-${c.nome}`;
          const v = valores[c.nome];
          const set = (x: unknown) => setValores((o) => ({ ...o, [c.nome]: x }));
          let entrada;
          if (c.tipo === "logico") {
            entrada = <input id={id} type="checkbox" checked={Boolean(v)} onChange={(e) => set(e.target.checked)} />;
          } else if (c.tipo === "data") {
            entrada = <input id={id} type="date" value={(v as string) ?? ""} onChange={(e) => set(e.target.value)} />;
          } else if (c.tipo === "opcoes") {
            entrada = (
              <select id={id} value={v as string} onChange={(e) => set(e.target.value)}>
                {c.opcoes!.map((o) => (
                  <option key={o.valor} value={o.valor}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            );
          } else if (c.tipo === "referencia") {
            entrada = (
              <select id={id} value={(v as string) ?? ""} required={c.obrigatorio} onChange={(e) => set(e.target.value)}>
                <option value="">Selecione…</option>
                {(refs[c.nome] ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.rotulo}
                  </option>
                ))}
              </select>
            );
          } else if (c.tipo === "longo") {
            entrada = <textarea id={id} rows={3} value={(v as string) ?? ""} onChange={(e) => set(e.target.value)} />;
          } else {
            entrada = <input id={id} value={(v as string) ?? ""} required={c.obrigatorio} onChange={(e) => set(e.target.value)} />;
          }
          return (
            <Campo key={c.nome} rotulo={c.rotulo + (c.obrigatorio ? " *" : "")} id={id} ajuda={c.ajuda}>
              {entrada}
            </Campo>
          );
        })}
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <div className="linha-botoes">
        <button className="botao primario" type="submit" disabled={enviando}>
          {enviando ? "Salvando…" : "Salvar"}
        </button>
        <button type="button" className="botao-link" onClick={onFechar}>
          Cancelar
        </button>
        {podeExcluir && linha && !confirmarExclusao && (
          <button type="button" className="botao perigo" onClick={() => setConfirmarExclusao(true)}>
            Excluir
          </button>
        )}
        {podeExcluir && linha && confirmarExclusao && (
          <span className="confirmar">
            Excluir de vez?
            <button type="button" className="botao perigo" onClick={() => onExcluir(linha)}>
              Sim, excluir
            </button>
            <button type="button" className="botao-link" onClick={() => setConfirmarExclusao(false)}>
              Não
            </button>
          </span>
        )}
      </div>
    </form>
  );
}
