// Tipos e regras das fichas técnicas (Fase 2).
// As regras que bloqueiam ficam também no banco (problemas_ficha); aqui elas
// servem para avisar na hora, enquanto a pessoa preenche.

export type StatusFicha = "rascunho" | "em_aprovacao" | "aprovada" | "substituida";
export type Categoria = "igq" | "quantitativo" | "por_indicador";
export type Polaridade = "menor_melhor" | "maior_melhor" | "nao_se_aplica";
export type TipoRegra = "faixas" | "tudo_ou_nada" | "envio";
export type Operador = "<=" | "<" | ">=" | ">" | "=";
export type Funcao = "gerente_processos" | "coordenacao_modelagem";

export interface Faixa {
  de: number | null;
  inclui_de: boolean;
  ate: number | null;
  inclui_ate: boolean;
  pontos: number | null;
}

export interface Componente {
  id?: string;
  versao_id?: string;
  ordem: number;
  rotulo: string;
  tipo_regra: TipoRegra;
  operador: Operador | null;
  valor: number | null;
  faixas: Faixa[];
  pontos_max: number | null;
  meta_texto: string;
}

export interface Grupo {
  id: string;
  nome: string;
  ordem: number;
  ativo: boolean;
}

export interface Indicador {
  id: string;
  codigo: string;
  nome_curto: string;
  grupo_id: string | null;
  categoria: Categoria;
  ordem: number;
  ativo: boolean;
}

export const CAMPOS_TEXTO = [
  "nome", "objetivo", "conceituacao", "importancia", "metodo_calculo", "numerador", "denominador",
  "unidade_medida", "periodicidade", "fonte_dados", "fonte_verificacao", "observacoes", "referencia_meta", "referencias",
] as const;

export interface Versao {
  id: string;
  indicador_id: string;
  versao: number;
  status: StatusFicha;
  rodada: number;
  nome: string;
  objetivo: string;
  conceituacao: string;
  importancia: string;
  metodo_calculo: string;
  numerador: string;
  denominador: string;
  unidade_medida: string;
  casas_decimais: number;
  polaridade: Polaridade | null;
  periodicidade: string;
  fonte_dados: string;
  fonte_verificacao: string;
  observacoes: string;
  referencia_meta: string;
  referencias: string;
  tipos_servico: string[];
  origem: string | null;
  motivo_alteracao: string | null;
  nota_interna: string | null;
  criado_por: string | null;
  criado_em: string;
  atualizado_por: string | null;
  atualizado_em: string;
  enviado_por: string | null;
  enviado_em: string | null;
  aprovado_em: string | null;
}

export interface Decisao {
  id: string;
  versao_id: string;
  rodada: number;
  funcao: Funcao;
  usuario_id: string;
  decisao: "aprovada" | "devolvida";
  comentario: string | null;
  momento: string;
}

export const STATUS: Record<StatusFicha, { rotulo: string; selo: "ok" | "alerta" | "erro" | "neutro" | "info" }> = {
  rascunho: { rotulo: "Rascunho", selo: "neutro" },
  em_aprovacao: { rotulo: "Em aprovação", selo: "alerta" },
  aprovada: { rotulo: "Aprovada", selo: "ok" },
  substituida: { rotulo: "Substituída", selo: "info" },
};

export const CATEGORIAS: Record<Categoria, string> = {
  igq: "IGQ (Índice Global de Qualidade)",
  quantitativo: "Quantitativo (produção)",
  por_indicador: "Modelo anterior (desconto por indicador)",
};

export const POLARIDADES: Record<Polaridade, string> = {
  menor_melhor: "Quanto menor, melhor",
  maior_melhor: "Quanto maior, melhor",
  nao_se_aplica: "Não se aplica (envio)",
};

export const TIPOS_REGRA: Record<TipoRegra, { rotulo: string; ajuda: string }> = {
  faixas: { rotulo: "Por faixas", ajuda: "Cada faixa de resultado vale uma pontuação." },
  tudo_ou_nada: { rotulo: "Tudo ou nada", ajuda: "Cumpriu a meta: pontuação máxima. Não cumpriu: zero." },
  envio: { rotulo: "Envio de relatório", ajuda: "Enviou no prazo e completo: pontuação máxima. Não enviou: zero." },
};

export const FUNCOES: Record<Funcao, string> = {
  gerente_processos: "Gerente de Processos",
  coordenacao_modelagem: "Coordenação de Modelagem Técnica",
};

export const OPERADORES: { valor: Operador; rotulo: string; simbolo: string }[] = [
  { valor: "<=", rotulo: "menor ou igual a", simbolo: "≤" },
  { valor: "<", rotulo: "menor que", simbolo: "<" },
  { valor: ">=", rotulo: "maior ou igual a", simbolo: "≥" },
  { valor: ">", rotulo: "maior que", simbolo: ">" },
  { valor: "=", rotulo: "igual a", simbolo: "=" },
];

/** 1.66 → "1,66"; 90 → "90" */
export function numeroBr(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
}

/** "1,66" ou "1.66" → 1.66; vazio → null */
export function lerNumero(s: string): number | null {
  const t = s.trim().replace(/\s/g, "");
  if (!t) return null;
  const normal = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(normal);
  return Number.isFinite(n) ? n : null;
}

export function pontosTexto(p: number | null | undefined): string {
  if (p === null || p === undefined) return "—";
  return `${numeroBr(p)} ${Math.abs(p) === 1 ? "ponto" : "pontos"}`;
}

/** Descreve uma faixa: "> 1,66 e ≤ 4,76", "≤ 1,66", "≥ 90", "qualquer valor". */
export function textoFaixa(f: Faixa): string {
  const ini = f.de === null ? null : `${f.inclui_de ? "≥" : ">"} ${numeroBr(f.de)}`;
  const fim = f.ate === null ? null : `${f.inclui_ate ? "≤" : "<"} ${numeroBr(f.ate)}`;
  if (ini && fim) {
    if (f.de === f.ate && f.inclui_de && f.inclui_ate) return `= ${numeroBr(f.de)}`;
    return `${ini} e ${fim}`;
  }
  return ini ?? fim ?? "qualquer valor";
}

export function faixaContem(f: Faixa, v: number): boolean {
  const okIni = f.de === null || (f.inclui_de ? v >= f.de : v > f.de);
  const okFim = f.ate === null || (f.inclui_ate ? v <= f.ate : v < f.ate);
  return okIni && okFim;
}

/**
 * Pontos de um componente para um resultado (mesma regra do banco).
 * Envio: 1 = enviado, 0 = não enviado. Sem resultado: 0. Fora de todas as faixas: null.
 */
export function pontuar(c: Componente, v: number | null): number | null {
  if (v === null) return 0;
  const max = c.pontos_max ?? 0;
  if (c.tipo_regra === "envio") return v >= 1 ? max : 0;
  if (c.tipo_regra === "tudo_ou_nada") {
    if (c.valor === null || c.operador === null) return null;
    const ok =
      c.operador === "<=" ? v <= c.valor :
      c.operador === "<" ? v < c.valor :
      c.operador === ">=" ? v >= c.valor :
      c.operador === ">" ? v > c.valor : v === c.valor;
    return ok ? max : 0;
  }
  for (const f of c.faixas) if (faixaContem(f, v)) return f.pontos;
  return null;
}

/** Duas faixas se sobrepõem se algum valor cabe nas duas. */
export function sobrepoem(a: Faixa, b: Faixa): boolean {
  const antesDoFim = (x: Faixa, y: Faixa) =>
    x.ate === null || y.de === null || x.ate > y.de || (x.ate === y.de && x.inclui_ate && y.inclui_de);
  return antesDoFim(a, b) && antesDoFim(b, a);
}

/** Valores que não caem em nenhuma faixa (lacunas), descritos em texto. */
export function lacunas(faixas: Faixa[]): string[] {
  if (faixas.length === 0) return [];
  const ini = (f: Faixa) => f.de ?? -Infinity;
  const ord = [...faixas].sort((x, y) => ini(x) - ini(y) || Number(y.inclui_de) - Number(x.inclui_de));
  const out: string[] = [];
  const p = ord[0];
  if (p.de !== null) out.push(p.inclui_de ? `abaixo de ${numeroBr(p.de)}` : `${numeroBr(p.de)} ou menos`);
  let fim: number | null = p.ate;
  let incl = p.inclui_ate;
  for (const f of ord.slice(1)) {
    if (fim === null) break;
    if (f.de !== null && f.de > fim) out.push(`entre ${numeroBr(fim)} e ${numeroBr(f.de)}`);
    else if (f.de !== null && f.de === fim && !incl && !f.inclui_de) out.push(`exatamente ${numeroBr(fim)}`);
    if (f.ate === null) fim = null;
    else if (f.ate > fim) { fim = f.ate; incl = f.inclui_ate; }
    else if (f.ate === fim) incl = incl || f.inclui_ate;
  }
  if (fim !== null) out.push(incl ? `acima de ${numeroBr(fim)}` : `${numeroBr(fim)} ou mais`);
  return out;
}

/** Texto da regra para o anexo: uma linha por faixa, ou a condição da meta. */
export function linhasRegra(c: Componente, unidade = ""): string[] {
  const u = !unidade || /envio/i.test(unidade) ? "" : unidade.trim() === "%" ? "%" : ` ${unidade.trim()}`;
  if (c.tipo_regra === "faixas") {
    return [...c.faixas]
      .sort((x, y) => (y.pontos ?? 0) - (x.pontos ?? 0))
      .map((f) => `${textoFaixa(f)}${u}: ${pontosTexto(f.pontos)}`);
  }
  if (c.tipo_regra === "tudo_ou_nada") {
    const op = OPERADORES.find((o) => o.valor === c.operador)?.simbolo ?? "?";
    return [`${op} ${numeroBr(c.valor)}${u}: ${pontosTexto(c.pontos_max)}`, `Não atingida: 0 ponto`];
  }
  return [`Enviado no prazo e completo: ${pontosTexto(c.pontos_max)}`, `Não enviado: 0 ponto`];
}

export interface Conferencia {
  bloqueios: string[];
  avisos: string[];
}

/** Confere a ficha enquanto é preenchida. Bloqueios = o que o banco também recusa. */
export function conferir(v: Partial<Versao>, comps: Componente[], categoria: Categoria): Conferencia {
  const bloqueios: string[] = [];
  const avisos: string[] = [];
  const vazio = (s: string | null | undefined) => !s || !s.trim();
  if (vazio(v.nome)) bloqueios.push("Preencha o nome do indicador.");
  if (vazio(v.objetivo)) bloqueios.push("Preencha o objetivo (especificação).");
  if (vazio(v.conceituacao)) bloqueios.push("Preencha a conceituação.");
  if (vazio(v.metodo_calculo)) bloqueios.push("Preencha o método de cálculo.");
  if (vazio(v.unidade_medida)) bloqueios.push("Informe a unidade de medida.");
  if (!v.polaridade) bloqueios.push("Informe se o resultado é melhor quando maior ou menor.");
  if (vazio(v.fonte_verificacao)) bloqueios.push("Informe a fonte de verificação.");
  if ((v.versao ?? 1) > 1 && vazio(v.motivo_alteracao)) bloqueios.push("Explique o que mudou em relação à versão anterior.");
  if (vazio(v.importancia)) avisos.push("A importância está vazia.");
  if (vazio(v.numerador) && v.polaridade !== "nao_se_aplica") avisos.push("O numerador está vazio.");
  if ((v.tipos_servico ?? []).length === 0) avisos.push("Nenhum tipo de serviço marcado: a ficha não aparecerá como sugestão para nenhuma unidade.");

  if (categoria === "igq" && comps.length === 0) bloqueios.push("Cadastre a meta e a pontuação.");
  comps.forEach((c, i) => {
    const rot = `Meta ${i + 1}${c.rotulo.trim() ? ` (${c.rotulo.trim()})` : ""}`;
    if (categoria === "igq" && !(c.pontos_max && c.pontos_max > 0)) bloqueios.push(`${rot}: informe a pontuação máxima.`);
    if (vazio(c.meta_texto)) bloqueios.push(`${rot}: escreva a meta como sairá no anexo.`);
    if (c.tipo_regra === "tudo_ou_nada" && (c.operador === null || c.valor === null)) {
      bloqueios.push(`${rot}: informe a condição da meta (ex.: ≤ 20).`);
    }
    if (c.tipo_regra === "faixas") {
      if (c.faixas.length === 0) {
        bloqueios.push(`${rot}: cadastre as faixas de pontuação.`);
        return;
      }
      if (c.faixas.some((f) => f.pontos === null)) bloqueios.push(`${rot}: há faixa sem pontos.`);
      if (c.faixas.some((f) => f.de !== null && f.ate !== null && f.de > f.ate)) bloqueios.push(`${rot}: há faixa com início maior que o fim.`);
      const maior = Math.max(...c.faixas.map((f) => f.pontos ?? 0));
      if (c.pontos_max !== null && maior !== c.pontos_max) {
        bloqueios.push(`${rot}: a maior faixa vale ${numeroBr(maior)} ponto(s), mas a pontuação máxima é ${numeroBr(c.pontos_max)}.`);
      }
      for (let a = 0; a < c.faixas.length; a++) {
        for (let b = a + 1; b < c.faixas.length; b++) {
          if (sobrepoem(c.faixas[a], c.faixas[b])) {
            bloqueios.push(`${rot}: as faixas "${textoFaixa(c.faixas[a])}" e "${textoFaixa(c.faixas[b])}" se sobrepõem.`);
          }
        }
      }
      const l = lacunas(c.faixas);
      if (l.length) avisos.push(`${rot}: resultados sem pontuação definida: ${l.join("; ")}.`);
    }
  });
  if (categoria === "igq" && v.polaridade === "nao_se_aplica" && comps.some((c) => c.tipo_regra !== "envio")) {
    avisos.push("A polaridade é \"não se aplica\", mas há meta numérica. Confira.");
  }
  return { bloqueios, avisos };
}

export function somaPontos(comps: Componente[]): number {
  return comps.reduce((s, c) => s + (c.pontos_max ?? 0), 0);
}

export function novaFaixa(): Faixa {
  return { de: null, inclui_de: true, ate: null, inclui_ate: true, pontos: null };
}

export function novoComponente(ordem: number): Componente {
  return { ordem, rotulo: "", tipo_regra: "tudo_ou_nada", operador: "<=", valor: null, faixas: [], pontos_max: null, meta_texto: "" };
}

/** Campos que diferem entre duas versões (para mostrar o que mudou). */
export function diferencas(a: Partial<Versao>, b: Partial<Versao>): string[] {
  const nomes: Record<string, string> = {
    nome: "Nome", objetivo: "Objetivo", conceituacao: "Conceituação", importancia: "Importância",
    metodo_calculo: "Método de cálculo", numerador: "Numerador", denominador: "Denominador",
    unidade_medida: "Unidade de medida", casas_decimais: "Casas decimais", polaridade: "Polaridade",
    periodicidade: "Periodicidade", fonte_dados: "Fonte dos dados", fonte_verificacao: "Fonte de verificação",
    observacoes: "Observações", referencia_meta: "Referência da meta", referencias: "Referências",
    tipos_servico: "Tipos de serviço",
  };
  return Object.keys(nomes).filter((k) => JSON.stringify(a[k as keyof Versao] ?? null) !== JSON.stringify(b[k as keyof Versao] ?? null)).map((k) => nomes[k]);
}
