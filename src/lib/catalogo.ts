import { supabase } from "./supabase";
import type { Componente, Decisao, Funcao, Grupo, Indicador, Versao } from "./fichas";

export interface ResumoVersao {
  id: string;
  indicador_id: string;
  versao: number;
  status: Versao["status"];
  rodada: number;
  nome: string;
  atualizado_em: string;
  enviado_em: string | null;
  aprovado_em: string | null;
}

export interface LinhaCatalogo {
  indicador: Indicador;
  grupo: Grupo | null;
  vigente: ResumoVersao | null;
  aberta: ResumoVersao | null;
  pontosVigente: number | null;
  pontosAberta: number | null;
}

export interface Aprovador {
  funcao: Funcao;
  usuario_id: string;
  nome: string;
}

function erro(e: { message: string } | null) {
  if (e) throw e;
}

export async function carregarCatalogo(): Promise<{ grupos: Grupo[]; linhas: LinhaCatalogo[]; decisoes: Decisao[] }> {
  const [g, i, v, c, d] = await Promise.all([
    supabase.from("grupos_indicador").select("id, nome, ordem, ativo").order("ordem"),
    supabase.from("indicadores").select("id, codigo, nome_curto, grupo_id, categoria, ordem, ativo").order("ordem").order("codigo"),
    supabase.from("ficha_versoes").select("id, indicador_id, versao, status, rodada, nome, atualizado_em, enviado_em, aprovado_em"),
    supabase.from("ficha_componentes").select("versao_id, pontos_max"),
    supabase.from("ficha_aprovacoes").select("id, versao_id, rodada, funcao, usuario_id, decisao, comentario, momento"),
  ]);
  erro(g.error); erro(i.error); erro(v.error); erro(c.error); erro(d.error);
  const grupos = (g.data ?? []) as Grupo[];
  const versoes = (v.data ?? []) as ResumoVersao[];
  const pontos: Record<string, number> = {};
  for (const x of (c.data ?? []) as { versao_id: string; pontos_max: number | null }[]) {
    pontos[x.versao_id] = (pontos[x.versao_id] ?? 0) + Number(x.pontos_max ?? 0);
  }
  const linhas = ((i.data ?? []) as Indicador[]).map((ind) => {
    const doInd = versoes.filter((x) => x.indicador_id === ind.id).sort((a, b) => b.versao - a.versao);
    const vigente = doInd.find((x) => x.status === "aprovada") ?? null;
    const aberta = doInd.find((x) => x.status === "rascunho" || x.status === "em_aprovacao") ?? null;
    return {
      indicador: ind,
      grupo: grupos.find((gg) => gg.id === ind.grupo_id) ?? null,
      vigente,
      aberta,
      pontosVigente: vigente ? pontos[vigente.id] ?? 0 : null,
      pontosAberta: aberta ? pontos[aberta.id] ?? 0 : null,
    };
  });
  return { grupos, linhas, decisoes: (d.data ?? []) as Decisao[] };
}

export async function carregarAprovadores(): Promise<Aprovador[]> {
  const r = await supabase.rpc("aprovadores");
  erro(r.error);
  return (r.data ?? []) as Aprovador[];
}

export async function nomesUsuarios(ids: (string | null | undefined)[]): Promise<Record<string, string>> {
  const unicos = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (unicos.length === 0) return {};
  const r = await supabase.rpc("nomes_usuarios", { p_ids: unicos });
  erro(r.error);
  const out: Record<string, string> = {};
  for (const x of (r.data ?? []) as { id: string; nome: string }[]) out[x.id] = x.nome;
  return out;
}

export async function carregarComponentes(versaoIds: string[]): Promise<Record<string, Componente[]>> {
  if (versaoIds.length === 0) return {};
  const r = await supabase.from("ficha_componentes").select("*").in("versao_id", versaoIds).order("ordem");
  erro(r.error);
  const out: Record<string, Componente[]> = {};
  for (const c of (r.data ?? []) as Componente[]) {
    (out[c.versao_id!] ??= []).push({
      ...c,
      valor: c.valor === null ? null : Number(c.valor),
      pontos_max: c.pontos_max === null ? null : Number(c.pontos_max),
      faixas: (c.faixas ?? []).map((f) => ({ ...f, de: f.de ?? null, ate: f.ate ?? null, inclui_de: f.inclui_de ?? true, inclui_ate: f.inclui_ate ?? true })),
    });
  }
  return out;
}

/** Versões completas (todas as colunas) de um ou mais indicadores. */
export async function carregarVersoes(filtro: { indicador?: string; ids?: string[] }): Promise<Versao[]> {
  let q = supabase.from("ficha_versoes").select("*");
  if (filtro.indicador) q = q.eq("indicador_id", filtro.indicador);
  if (filtro.ids) q = q.in("id", filtro.ids);
  const r = await q.order("versao", { ascending: false });
  erro(r.error);
  return (r.data ?? []) as Versao[];
}
