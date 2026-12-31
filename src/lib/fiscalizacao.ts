// Dados da fiscalização (Fase 4): trimestre, o que lançar, lançamentos, entregas.
import { supabase } from "./supabase";
import type { Categoria, Componente, Versao } from "./fichas";
import { carregarItens, carregarQuadros, type ItemDetalhado, type Quadro } from "./contratos";
import { carregarVersoes } from "./catalogo";
import type { Motivo, Situacao, StatusTrimestre } from "./apuracao";
import type { TextosParecer } from "./parecer";

export interface Trimestre {
  id: string;
  contrato_id: string;
  ano: number;
  trimestre: number;
  status: StatusTrimestre;
  versao: number;
  numero_parecer: string | null;
  textos: TextosParecer;
  justificativa_retificacao: string | null;
  criado_em: string;
  validado_por: string | null;
  validado_em: string | null;
}

export interface Resultado {
  id?: string;
  trimestre_id: string;
  competencia: string;
  quadro_item_id: string;
  componente_id: string | null;
  numerador: number | null;
  denominador: number | null;
  valor: number | null;
  situacao: Situacao;
  motivo: Motivo | null;
  condicao_zera: boolean;
  justificativa: string | null;
  pontos?: number | null;
  cumprida?: boolean | null;
}

export interface ItemLancar {
  competencia: string;
  quadro_id: string;
  quadro_item_id: string;
  indicador_id: string;
  categoria: Categoria;
  componente_id: string | null;
  valorado: boolean;
  nome: string;
}

/** Uma linha da grade: o mesmo item/meta nos três meses. */
export interface LinhaGrade {
  chave: string;
  nome: string;
  categoria: Categoria;
  tipo: "producao" | "acompanhamento" | "envio" | "taxa";
  item: ItemDetalhado;
  componente: Componente | null;
  versao: Versao;
  regime: Quadro["regime"];
  /** quadro_item_id por competência (o quadro pode mudar no meio do trimestre) */
  porMes: Record<string, { quadro_item_id: string; componente: Componente | null } | undefined>;
}

export interface DadosTrimestre {
  t: Trimestre;
  itens: ItemLancar[];
  linhas: LinhaGrade[];
  quadros: Quadro[];
  resultados: Resultado[];
  entregas: Record<string, { data_entrega: string | null; observacao: string | null }>;
  prazos: Record<string, string>;
  versoes: { versao: number; validado_em: string; numero_parecer: string | null; resultados: Resultado[] }[];
  importados?: ParecerImportado[];
}

export interface ParecerImportado {
  id: string;
  arquivo_nome: string;
  numero_parecer: string | null;
  link_sei: string | null;
  paginas: number;
  importado_em: string;
}

const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));

export async function carregarTrimestre(id: string, meses: string[] | null = null): Promise<DadosTrimestre> {
  const t = await supabase.from("trimestres").select("*").eq("id", id).single();
  if (t.error) throw t.error;
  const tri = t.data as Trimestre;
  const comp = meses ?? [0, 1, 2].map((k) => `${tri.ano}-${String((tri.trimestre - 1) * 3 + 1 + k).padStart(2, "0")}-01`);

  const [it, rs, en, vs, im] = await Promise.all([
    supabase.rpc("itens_do_trimestre", { p_trimestre: id }),
    supabase.from("resultados").select("*").eq("trimestre_id", id),
    supabase.from("entregas").select("*").eq("contrato_id", tri.contrato_id).in("competencia", comp),
    supabase.from("trimestre_versoes").select("versao, validado_em, numero_parecer, resultados").eq("trimestre_id", id).order("versao"),
    supabase.from("pareceres_importados").select("id, arquivo_nome, numero_parecer, link_sei, paginas, importado_em").eq("trimestre_id", id).order("importado_em"),
  ]);
  for (const r of [it, rs, en, vs, im]) if (r.error) throw r.error;
  const itens = (it.data ?? []) as ItemLancar[];

  const prazos: Record<string, string> = {};
  await Promise.all(
    comp.map(async (c) => {
      const p = await supabase.rpc("prazo_relatorio", { p_competencia: c });
      if (!p.error && p.data) prazos[c] = p.data as string;
    }),
  );

  const quadroIds = [...new Set(itens.map((i) => i.quadro_id))];
  const todosQuadros = await carregarQuadros(tri.contrato_id);
  const quadros = todosQuadros.filter((q) => quadroIds.includes(q.id));
  const detalhes = await carregarItens(quadroIds);
  const itensQuadro = Object.values(detalhes).flat();
  const versoes = await carregarVersoes({ ids: [...new Set(itensQuadro.map((i) => i.ficha_versao_id))] });

  // agrupa por indicador + meta (rótulo) para formar as linhas da grade
  const linhas: LinhaGrade[] = [];
  for (const i of itens) {
    const det = itensQuadro.find((x) => x.id === i.quadro_item_id)!;
    const c = i.componente_id ? det.comps.find((x) => x.id === i.componente_id) ?? null : null;
    const chave = `${i.indicador_id}|${c ? c.ordem : "-"}`;
    let l = linhas.find((x) => x.chave === chave);
    if (!l) {
      const q = quadros.find((x) => x.id === i.quadro_id)!;
      const tipo: LinhaGrade["tipo"] =
        i.categoria === "quantitativo" ? (i.valorado ? "producao" : "acompanhamento") : c?.tipo_regra === "envio" ? "envio" : "taxa";
      l = {
        chave, nome: i.nome, categoria: i.categoria, tipo, item: det, componente: c,
        versao: versoes.find((v) => v.id === det.ficha_versao_id)!, regime: q.regime, porMes: {},
      };
      linhas.push(l);
    }
    l.porMes[i.competencia] = { quadro_item_id: i.quadro_item_id, componente: c };
  }

  const resultados = ((rs.data ?? []) as Resultado[]).map((r) => ({
    ...r, numerador: num(r.numerador), denominador: num(r.denominador), valor: num(r.valor), pontos: num(r.pontos),
  }));
  const entregas: DadosTrimestre["entregas"] = {};
  for (const e of (en.data ?? []) as { competencia: string; data_entrega: string | null; observacao: string | null }[]) {
    entregas[e.competencia] = { data_entrega: e.data_entrega, observacao: e.observacao };
  }
  return {
    t: { ...tri, textos: tri.textos ?? {} }, itens, linhas, quadros, resultados, entregas, prazos,
    versoes: (vs.data ?? []) as DadosTrimestre["versoes"],
    importados: (im.data ?? []) as ParecerImportado[],
  };
}

export function chaveResultado(quadroItem: string, componente: string | null, competencia: string) {
  return `${quadroItem}|${componente ?? "-"}|${competencia}`;
}
