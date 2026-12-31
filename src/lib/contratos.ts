// Dados e regras dos contratos: instrumentos do acervo e quadro de indicadores (Fase 3).
import { supabase } from "./supabase";
import { lacunas, sobrepoem, somaPontos, textoFaixa, type Categoria, type Componente, type Faixa, type StatusFicha } from "./fichas";
import type { Instrumento, Regime, StatusQuadro } from "./acervo";

export interface ContratoResumo {
  id: string;
  numero: string;
  modelo: "regular" | "emergencial";
  regime_qualidade: Regime;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
  processo_sei: string | null;
  unidade: { id: string; nome: string; sigla: string | null; tipo_servico_id: string | null } | null;
  oss: { id: string; nome: string } | null;
}

export interface Quadro {
  id: string;
  contrato_id: string;
  versao: number;
  status: StatusQuadro;
  regime: Regime;
  tabela_igq: Faixa[];
  instrumento_id: string | null;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
  motivo_alteracao: string | null;
  observacoes: string | null;
  criado_por: string | null;
  criado_em: string;
  atualizado_por: string | null;
  atualizado_em: string;
  formalizado_por: string | null;
  formalizado_em: string | null;
}

export interface ItemQuadro {
  id?: string;
  quadro_id?: string;
  indicador_id: string;
  ficha_versao_id: string;
  ordem: number;
  meta_mensal: number | null;
  faixas_repasse: Faixa[];
  desconto_percentual: number | null;
  observacao: string | null;
  valorado: boolean;
  urgencia_emergencia: boolean;
}

/** Item com o que a tela precisa saber do indicador e da ficha escolhida. */
export interface ItemDetalhado extends ItemQuadro {
  codigo: string;
  nome_curto: string;
  categoria: Categoria;
  grupo_id: string | null;
  ficha_versao: number;
  ficha_status: StatusFicha;
  comps: Componente[];
}

const erro = (e: { message: string } | null) => {
  if (e) throw e;
};

const normalizarFaixas = (fs: Faixa[] | null | undefined): Faixa[] =>
  (fs ?? []).map((f) => ({ de: f.de ?? null, ate: f.ate ?? null, inclui_de: f.inclui_de ?? true, inclui_ate: f.inclui_ate ?? true, pontos: f.pontos ?? null }));

export async function carregarContratos(): Promise<ContratoResumo[]> {
  const r = await supabase
    .from("contratos")
    .select("id, numero, modelo, regime_qualidade, vigencia_inicio, vigencia_fim, processo_sei, unidade:unidades(id, nome, sigla, tipo_servico_id), oss:oss(id, nome)")
    .order("numero");
  erro(r.error);
  return (r.data ?? []) as unknown as ContratoResumo[];
}

export async function carregarInstrumentos(contratoId?: string, comTexto = false): Promise<Instrumento[]> {
  const campos = "id, contrato_id, tipo, numero, data_assinatura, data_publicacao, vigencia_inicio, vigencia_fim, valor, objeto, processo_sei, documento_sei, link_documento, altera_metas, arquivo_nome, arquivo_hash, arquivo_paginas, criado_por, criado_em, atualizado_por, atualizado_em";
  let q = supabase.from("instrumentos").select(comTexto ? `${campos}, texto` : campos);
  if (contratoId) q = q.eq("contrato_id", contratoId);
  const r = await q;
  erro(r.error);
  return ((r.data ?? []) as unknown as Instrumento[]).map((i) => ({ ...i, valor: i.valor === null ? null : Number(i.valor) }));
}

export async function carregarQuadros(contratoId?: string): Promise<Quadro[]> {
  let q = supabase.from("contrato_quadros").select("*");
  if (contratoId) q = q.eq("contrato_id", contratoId);
  const r = await q.order("versao", { ascending: false });
  erro(r.error);
  return ((r.data ?? []) as Quadro[]).map((x) => ({ ...x, tabela_igq: normalizarFaixas(x.tabela_igq) }));
}

export async function carregarItens(quadroIds: string[]): Promise<Record<string, ItemDetalhado[]>> {
  if (!quadroIds.length) return {};
  const r = await supabase
    .from("quadro_itens")
    .select("*, indicador:indicadores(codigo, nome_curto, categoria, grupo_id), ficha:ficha_versoes(versao, status)")
    .in("quadro_id", quadroIds)
    .order("ordem");
  erro(r.error);
  type Linha = ItemQuadro & {
    indicador: { codigo: string; nome_curto: string; categoria: Categoria; grupo_id: string | null };
    ficha: { versao: number; status: StatusFicha };
  };
  const linhas = (r.data ?? []) as unknown as Linha[];
  const versoes = [...new Set(linhas.map((l) => l.ficha_versao_id))];
  const c = versoes.length ? await supabase.from("ficha_componentes").select("*").in("versao_id", versoes).order("ordem") : { data: [], error: null };
  erro(c.error);
  const porVersao: Record<string, Componente[]> = {};
  for (const x of (c.data ?? []) as Componente[]) {
    (porVersao[x.versao_id!] ??= []).push({ ...x, pontos_max: x.pontos_max === null ? null : Number(x.pontos_max), valor: x.valor === null ? null : Number(x.valor) });
  }
  const out: Record<string, ItemDetalhado[]> = {};
  for (const l of linhas) {
    (out[l.quadro_id!] ??= []).push({
      id: l.id, quadro_id: l.quadro_id, indicador_id: l.indicador_id, ficha_versao_id: l.ficha_versao_id, ordem: l.ordem,
      meta_mensal: l.meta_mensal === null ? null : Number(l.meta_mensal),
      faixas_repasse: normalizarFaixas(l.faixas_repasse),
      desconto_percentual: l.desconto_percentual === null ? null : Number(l.desconto_percentual),
      observacao: l.observacao,
      valorado: l.valorado ?? true,
      urgencia_emergencia: l.urgencia_emergencia ?? false,
      codigo: l.indicador.codigo, nome_curto: l.indicador.nome_curto, categoria: l.indicador.categoria, grupo_id: l.indicador.grupo_id,
      ficha_versao: l.ficha.versao, ficha_status: l.ficha.status, comps: porVersao[l.ficha_versao_id] ?? [],
    });
  }
  return out;
}

export function maximoFaixas(f: Faixa[]): number {
  return f.reduce((m, x) => Math.max(m, x.pontos ?? 0), 0);
}

export function pontosIgq(itens: ItemDetalhado[]): number {
  return itens.filter((i) => i.categoria === "igq").reduce((s, i) => s + somaPontos(i.comps), 0);
}

export function percentualProducao(itens: ItemDetalhado[]): number {
  return itens.filter((i) => i.categoria === "quantitativo" && i.valorado).reduce((s, i) => s + maximoFaixas(i.faixas_repasse), 0);
}

function conferirFaixas(rot: string, fs: Faixa[], bloqueios: string[], avisos: string[]) {
  for (let a = 0; a < fs.length; a++) {
    for (let b = a + 1; b < fs.length; b++) {
      if (sobrepoem(fs[a], fs[b])) bloqueios.push(`${rot}: as faixas "${textoFaixa(fs[a])}" e "${textoFaixa(fs[b])}" se sobrepõem.`);
    }
  }
  const l = lacunas(fs);
  if (l.length) avisos.push(`${rot}: resultados sem valor definido: ${l.join("; ")}.`);
}

/** Mesma conferência do banco (problemas_quadro), mais avisos que não bloqueiam. */
export function conferirQuadro(q: Pick<Quadro, "regime" | "tabela_igq">, itens: ItemDetalhado[]): { bloqueios: string[]; avisos: string[] } {
  const bloqueios: string[] = [];
  const avisos: string[] = [];
  if (itens.length === 0) bloqueios.push("O quadro não tem indicadores.");
  for (const i of itens) {
    if (i.ficha_status !== "aprovada") bloqueios.push(`${i.nome_curto}: a ficha usada (versão ${i.ficha_versao}) não está aprovada.`);
    if (i.categoria === "quantitativo" && !i.valorado) continue;
    if (i.categoria === "quantitativo") {
      if (!(i.meta_mensal && i.meta_mensal > 0)) bloqueios.push(`${i.nome_curto}: informe a meta mensal (volume contratado).`);
      if (i.faixas_repasse.length === 0) bloqueios.push(`${i.nome_curto}: informe as faixas de repasse da produção.`);
      else conferirFaixas(i.nome_curto, i.faixas_repasse, bloqueios, avisos);
    } else if (q.regime === "por_indicador" && !(i.desconto_percentual && i.desconto_percentual > 0)) {
      bloqueios.push(`${i.nome_curto}: informe o % de desconto do modelo anterior.`);
    }
  }
  if (q.regime === "igq") {
    const p = pontosIgq(itens);
    if (p !== 100) bloqueios.push(`Os indicadores do IGQ somam ${p} pontos. Precisam somar 100.`);
    if (q.tabela_igq.length === 0) bloqueios.push("Preencha a tabela de pontuação do IGQ → % a pagar.");
    else conferirFaixas("Tabela do IGQ", q.tabela_igq, bloqueios, avisos);
    const maxIgq = maximoFaixas(q.tabela_igq);
    if (q.tabela_igq.length && maxIgq !== 10) avisos.push(`A tabela do IGQ paga no máximo ${maxIgq}% do valor global; o padrão é 10%.`);
  }
  const prod = itens.filter((i) => i.categoria === "quantitativo" && i.valorado);
  const pct = percentualProducao(itens);
  if (prod.length > 0 && pct !== 20) bloqueios.push(`As metas de produção somam ${pct}% do valor global. A parte de produção é 20%.`);
  if (prod.length === 0) avisos.push("O quadro ainda não tem metas de produção (os 20% quantitativos).");
  return { bloqueios, avisos };
}

export function dataBr(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export function moeda(v: number | null | undefined): string {
  if (v === null || v === undefined) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
