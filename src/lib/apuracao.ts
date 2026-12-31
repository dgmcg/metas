// Cálculos da fiscalização (Fase 4). As mesmas regras rodam no banco
// (resultado_ao_gravar, igq_do_trimestre); aqui servem para mostrar o resultado na hora.
import { faixaContem, pontuar, type Componente, type Faixa } from "./fichas";

export type Situacao = "apurado" | "impossibilitado" | "suspenso";
export type Motivo = "nao_enviado" | "incompleto" | "ilegivel" | "confuso" | "corrompido";
export type StatusTrimestre = "aberto" | "validado" | "em_retificacao";

export const MOTIVOS: Record<Motivo, string> = {
  nao_enviado: "Dados não enviados",
  incompleto: "Dados incompletos",
  ilegivel: "Dados ilegíveis",
  confuso: "Dados confusos",
  corrompido: "Arquivo corrompido",
};

export const STATUS_TRIMESTRE: Record<StatusTrimestre, { rotulo: string; selo: "ok" | "alerta" | "neutro" | "info" }> = {
  aberto: { rotulo: "Em lançamento", selo: "neutro" },
  validado: { rotulo: "Validado", selo: "ok" },
  em_retificacao: { rotulo: "Em retificação", selo: "alerta" },
};

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function mesesDoTrimestre(ano: number, tri: number): string[] {
  return [0, 1, 2].map((k) => `${ano}-${String((tri - 1) * 3 + 1 + k).padStart(2, "0")}-01`);
}

export function nomeMes(iso: string, maiuscula = false): string {
  const m = MESES[Number(iso.slice(5, 7)) - 1];
  return maiuscula ? m.charAt(0).toUpperCase() + m.slice(1) : m;
}

export function rotuloTrimestre(ano: number, tri: number): string {
  return `${tri}º trimestre de ${ano}`;
}

/** Trimestre de uma data (para sugerir o trimestre a abrir). */
export function trimestreDe(d: Date): { ano: number; tri: number } {
  return { ano: d.getFullYear(), tri: Math.floor(d.getMonth() / 3) + 1 };
}

export function trimestreAnterior(ano: number, tri: number): { ano: number; tri: number } {
  return tri === 1 ? { ano: ano - 1, tri: 4 } : { ano, tri: tri - 1 };
}

/** Multiplicador pelo texto da unidade de medida da ficha (igual ao banco). */
export function fator(unidade: string): number {
  if (/1\.?000|por mil/i.test(unidade)) return 1000;
  if (unidade.includes("%")) return 100;
  return 1;
}

export function calcularValor(num: number | null, den: number | null, unidade: string): number | null {
  if (num === null || den === null) return null;
  if (den === 0) return 0;
  return Math.round((num / den) * fator(unidade) * 10000) / 10000;
}

export function valorFaixas(faixas: Faixa[], v: number | null): number | null {
  if (v === null) return null;
  for (const f of faixas) if (faixaContem(f, v)) return f.pontos;
  return null;
}

/** A meta do componente foi cumprida? (envio: 1 = enviado) */
export function cumpre(c: Componente, v: number | null): boolean {
  if (v === null) return false;
  if (c.tipo_regra === "envio") return v >= 1;
  if (c.tipo_regra === "tudo_ou_nada") {
    if (c.valor === null) return false;
    return c.operador === "<=" ? v <= c.valor : c.operador === "<" ? v < c.valor : c.operador === ">=" ? v >= c.valor : c.operador === ">" ? v > c.valor : v === c.valor;
  }
  const max = Math.max(...c.faixas.map((f) => f.pontos ?? 0));
  const p = valorFaixas(c.faixas, v);
  return p !== null && p === max;
}

export interface Lancamento {
  numerador: number | null;
  denominador: number | null;
  valor: number | null;
  situacao: Situacao;
  motivo: Motivo | null;
  condicao_zera: boolean;
  justificativa: string | null;
}

/** Pontos de um lançamento de IGQ, como o banco calcula. */
export function pontosLancamento(c: Componente, l: Lancamento, unidade: string): { valor: number | null; pontos: number; cumprida: boolean } {
  const valor = l.numerador !== null && l.denominador !== null ? calcularValor(l.numerador, l.denominador, unidade) : l.valor;
  if (l.situacao === "impossibilitado" || l.condicao_zera) return { valor, pontos: 0, cumprida: false };
  return { valor, pontos: pontuar(c, valor) ?? 0, cumprida: cumpre(c, valor) };
}

export interface ResultadoProducao {
  total: number;
  metaTrimestre: number;
  meses: number;
  percentual: number | null;
  pago: number | null;
  maximo: number;
  desconto: number;
  cumprida: boolean;
  excedente: number;
  compensavel: boolean;
}

/**
 * Produção do trimestre: % alcançado = produção somada ÷ meta somada (meses suspensos ficam de fora).
 * Valor pago pela faixa; o que falta para a fatia cheia é o apontamento. Abaixo da fatia cheia,
 * linhas que não são de urgência podem compensar nos dois trimestres seguintes; acima de 115%, excedente.
 */
export function producaoTrimestre(
  item: { meta_mensal: number | null; faixas_repasse: Faixa[]; urgencia_emergencia: boolean },
  valores: (number | null)[],
): ResultadoProducao {
  const validos = valores.filter((v): v is number => v !== null);
  const meta = (item.meta_mensal ?? 0) * validos.length;
  const total = validos.reduce((s, v) => s + v, 0);
  const percentual = meta > 0 ? Math.round((total / meta) * 10000) / 100 : null;
  const maximo = item.faixas_repasse.reduce((m, f) => Math.max(m, f.pontos ?? 0), 0);
  const pago = valorFaixas(item.faixas_repasse, percentual);
  const cumprida = pago !== null && pago === maximo;
  const excedente = !item.urgencia_emergencia && meta > 0 ? Math.max(0, Math.floor(total - meta * 1.15)) : 0;
  return {
    total, metaTrimestre: meta, meses: validos.length, percentual, pago, maximo,
    desconto: pago === null ? 0 : Math.round((maximo - pago) * 10000) / 10000,
    cumprida, excedente, compensavel: !cumprida && !item.urgencia_emergencia,
  };
}

/** "Meta cumprida", "Meta não cumprida", "Impossibilitado de análise", "Análise suspensa". */
export function textoStatus(situacao: Situacao, cumprida: boolean | null): string {
  if (situacao === "impossibilitado") return "Impossibilitado de análise";
  if (situacao === "suspenso") return "Análise suspensa";
  return cumprida ? "Meta cumprida" : "Meta não cumprida";
}

/** Distribui um texto colado (planilha, SIMAS) em números: tabulação, ponto e vírgula ou quebra de linha. */
export function numerosColados(texto: string): (number | null)[] {
  return texto
    .trim()
    .split(/[\t\n\r;]+/)
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .map((s) => {
      const t = s.replace(/\s|%/g, "");
      const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t);
      return Number.isFinite(n) ? n : null;
    });
}
