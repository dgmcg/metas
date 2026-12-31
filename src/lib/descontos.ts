// Descontos (Fase 6): apontamentos gerados do parecer validado, fluxo e repasses.
import { supabase } from "./supabase";

export type Origem = "producao" | "igq" | "indicador";
export type StatusDesconto =
  | "apontado" | "notificado" | "em_defesa" | "defesa_decidida" | "em_recurso" | "recurso_decidido"
  | "aplicado" | "compensado" | "sem_desconto" | "cancelado";
export type TipoEvento =
  | "geracao" | "notificacao" | "defesa" | "decisao_defesa" | "recurso" | "decisao_recurso"
  | "aplicacao" | "compensacao" | "cancelamento" | "retificacao" | "base";
export type Decisao = "deferido" | "parcialmente_deferido" | "indeferido";

export const ORIGENS: Record<Origem, string> = {
  producao: "Produção (trimestre)",
  igq: "IGQ (mês)",
  indicador: "Indicador (modelo anterior)",
};

export const STATUS: Record<StatusDesconto, { rotulo: string; selo: "ok" | "alerta" | "erro" | "neutro" | "info"; aberto: boolean }> = {
  apontado: { rotulo: "Apontado", selo: "alerta", aberto: true },
  notificado: { rotulo: "OSS notificada", selo: "alerta", aberto: true },
  em_defesa: { rotulo: "Em defesa", selo: "info", aberto: true },
  defesa_decidida: { rotulo: "Defesa decidida", selo: "info", aberto: true },
  em_recurso: { rotulo: "Em recurso hierárquico", selo: "info", aberto: true },
  recurso_decidido: { rotulo: "Recurso decidido", selo: "info", aberto: true },
  aplicado: { rotulo: "Aplicado no repasse", selo: "erro", aberto: false },
  compensado: { rotulo: "Compensado (art. 15-A)", selo: "ok", aberto: false },
  sem_desconto: { rotulo: "Sem desconto (deferido)", selo: "ok", aberto: false },
  cancelado: { rotulo: "Cancelado", selo: "neutro", aberto: false },
};

export const EVENTOS: Record<TipoEvento, string> = {
  geracao: "Apontamento gerado do parecer",
  notificacao: "Notificação à OSS",
  defesa: "Defesa apresentada",
  decisao_defesa: "Decisão da defesa",
  recurso: "Recurso hierárquico",
  decisao_recurso: "Decisão do recurso",
  aplicacao: "Aplicado no repasse",
  compensacao: "Compensação automática",
  cancelamento: "Cancelamento",
  retificacao: "Parecer retificado",
  base: "Valor recalculado",
};

export const DECISOES: Record<Decisao, string> = {
  deferido: "Deferido (sem desconto)",
  parcialmente_deferido: "Parcialmente deferido",
  indeferido: "Indeferido (mantém o valor)",
};

/** Próximas etapas que a equipe pode registrar em cada situação. */
export const PROXIMAS: Record<StatusDesconto, TipoEvento[]> = {
  apontado: ["notificacao", "cancelamento"],
  notificado: ["defesa", "aplicacao", "cancelamento"],
  em_defesa: ["decisao_defesa", "cancelamento"],
  defesa_decidida: ["recurso", "aplicacao", "cancelamento"],
  em_recurso: ["decisao_recurso", "cancelamento"],
  recurso_decidido: ["aplicacao", "cancelamento"],
  aplicado: [],
  compensado: [],
  sem_desconto: [],
  cancelado: [],
};

export interface Apontamento {
  id: string;
  contrato_id: string;
  trimestre_id: string;
  versao_trimestre: number;
  numero_parecer: string | null;
  origem: Origem;
  indicador_id: string | null;
  competencia: string | null;
  ano: number;
  trimestre: number;
  descricao: string;
  percentual: number | null;
  meses_base: string[];
  base_total: number | null;
  valor_calculado: number | null;
  valor_final: number | null;
  memoria: Record<string, unknown>;
  compensavel: boolean;
  compensar_ate: number | null;
  status: StatusDesconto;
  criado_em: string;
  atualizado_em: string;
  /** preenchido no histórico importado (AppSheet) */
  id_externo: string | null;
}

export interface Evento {
  id: string;
  apontamento_id: string;
  tipo: TipoEvento;
  data: string | null;
  documento_sei: string | null;
  decisao: Decisao | null;
  valor_resultante: number | null;
  competencia_aplicacao: string | null;
  observacao: string | null;
  status_depois: StatusDesconto;
  autor: string | null;
  criado_em: string;
}

export interface Repasse {
  id?: string;
  contrato_id: string;
  vigencia_inicio: string;
  vigencia_fim: string | null;
  valor_mensal: number;
  rateio_indireto: number;
  excluir_rateio: boolean;
  instrumento_id: string | null;
  observacao: string | null;
}

const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));

export function normalizar(a: Apontamento): Apontamento {
  return { ...a, percentual: num(a.percentual), base_total: num(a.base_total), valor_calculado: num(a.valor_calculado), valor_final: num(a.valor_final) };
}

export async function carregarApontamentos(contrato?: string): Promise<Apontamento[]> {
  let q = supabase.from("apontamentos").select("*").order("ano", { ascending: false }).order("trimestre", { ascending: false }).order("competencia");
  if (contrato) q = q.eq("contrato_id", contrato);
  const r = await q;
  if (r.error) throw r.error;
  return ((r.data ?? []) as Apontamento[]).map(normalizar);
}

export async function carregarEventos(apontamento: string): Promise<Evento[]> {
  const r = await supabase.from("apontamento_eventos").select("*").eq("apontamento_id", apontamento).order("criado_em");
  if (r.error) throw r.error;
  return ((r.data ?? []) as Evento[]).map((e) => ({ ...e, valor_resultante: num(e.valor_resultante) }));
}

export async function carregarRepasses(contrato?: string): Promise<Repasse[]> {
  let q = supabase.from("contrato_repasses").select("*").order("vigencia_inicio", { ascending: false });
  if (contrato) q = q.eq("contrato_id", contrato);
  const r = await q;
  if (r.error) throw r.error;
  return ((r.data ?? []) as Repasse[]).map((x) => ({ ...x, valor_mensal: Number(x.valor_mensal), rateio_indireto: Number(x.rateio_indireto) }));
}

/** Trimestres validados cuja última versão ainda não gerou apontamentos. */
export async function pendentesDeGeracao(): Promise<{ id: string; contrato_id: string; ano: number; trimestre: number; versao: number; numero_parecer: string | null }[]> {
  const [t, g] = await Promise.all([
    supabase.from("trimestres").select("id, contrato_id, ano, trimestre, versao, numero_parecer, status").gte("versao", 1),
    supabase.from("geracoes_apontamentos").select("trimestre_id, versao_trimestre"),
  ]);
  if (t.error) throw t.error;
  if (g.error) throw g.error;
  const feitas = new Set(((g.data ?? []) as { trimestre_id: string; versao_trimestre: number }[]).map((x) => `${x.trimestre_id}|${x.versao_trimestre}`));
  type T = { id: string; contrato_id: string; ano: number; trimestre: number; versao: number; numero_parecer: string | null; status: string };
  return ((t.data ?? []) as T[])
    // usa sempre a última validação (em retificação, a versão anterior continua valendo)
    .filter((x) => !feitas.has(`${x.id}|${x.versao}`))
    .sort((a, b) => a.ano - b.ano || a.trimestre - b.trimestre);
}

export const reais = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const mesAno = (iso: string | null | undefined) => (iso ? `${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");

/** Planilha (CSV com ; e BOM, abre direto no Excel). */
export function csvApontamentos(lista: Apontamento[], nomeContrato: (id: string) => string): string {
  const cab = ["Unidade", "Ano", "Trimestre", "Competência", "Origem", "Descrição", "Parecer", "Percentual", "Base (R$)", "Valor calculado (R$)", "Valor final (R$)", "Situação"];
  const n = (v: number | null) => (v === null ? "" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 4, useGrouping: false }));
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const linhas = lista.map((a) =>
    [nomeContrato(a.contrato_id), String(a.ano), `${a.trimestre}º`, a.competencia ? mesAno(a.competencia) : "", ORIGENS[a.origem], a.descricao, a.numero_parecer ?? "",
     n(a.percentual), n(a.base_total), n(a.valor_calculado), n(a.valor_final), STATUS[a.status].rotulo].map(esc).join(";"),
  );
  return "\ufeff" + [cab.join(";"), ...linhas].join("\r\n");
}

export function resumo(lista: Apontamento[]) {
  const soma = (f: (a: Apontamento) => boolean) => lista.filter(f).reduce((s, a) => s + (a.valor_final ?? 0), 0);
  return {
    emAberto: soma((a) => STATUS[a.status].aberto),
    aplicado: soma((a) => a.status === "aplicado"),
    semValor: lista.filter((a) => STATUS[a.status].aberto && a.valor_final === null).length,
    compensado: lista.filter((a) => a.status === "compensado").reduce((s, a) => s + (a.valor_calculado ?? 0), 0),
  };
}
