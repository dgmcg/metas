// Leitura do trimestre já lançado: produção, IGQ, apontamentos, quadros do parecer
// e o "Onde se lê / Leia-se" das retificações. Só funções puras (testáveis).
import { maximoFaixas } from "./contratos";
import type { Faixa } from "./fichas";
import { MOTIVOS, nomeMes, producaoTrimestre, textoStatus, valorFaixas, type ResultadoProducao } from "./apuracao";
import { chaveResultado, type DadosTrimestre, type LinhaGrade, type Resultado } from "./fiscalizacao";
import type { DadosParecer, LinhaAcompanhamento, LinhaProducao, LinhaQualidade } from "./parecer";

export function mesesDe(d: Pick<DadosTrimestre, "t">): string[] {
  return [0, 1, 2].map((k) => `${d.t.ano}-${String((d.t.trimestre - 1) * 3 + 1 + k).padStart(2, "0")}-01`);
}

export function resultadoDe(d: Pick<DadosTrimestre, "resultados">, l: LinhaGrade, mes: string): Resultado | undefined {
  const p = l.porMes[mes];
  if (!p) return undefined;
  const k = chaveResultado(p.quadro_item_id, p.componente?.id ?? null, mes);
  return d.resultados.find((r) => chaveResultado(r.quadro_item_id, r.componente_id, r.competencia) === k);
}

/** Número com as casas decimais da ficha. */
export function formatar(v: number | null | undefined, casas = 2): string {
  if (v === null || v === undefined) return "—";
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: casas });
}

/** Texto do resultado de um mês, como vai no parecer. */
export function textoResultado(l: LinhaGrade, r: Resultado | undefined): string {
  if (!r) return "—";
  if (r.situacao === "impossibilitado") return `Impossibilitado de análise${r.motivo ? ` (${MOTIVOS[r.motivo].toLowerCase()})` : ""}`;
  if (r.situacao === "suspenso") return "Análise suspensa";
  if (l.tipo === "envio" || l.tipo === "acompanhamento") return (r.valor ?? 0) >= 1 ? "Enviado" : "Não enviado";
  const unidade = l.versao.unidade_medida.includes("%") ? "%" : "";
  return `${formatar(r.valor, l.versao.casas_decimais ?? 2)}${unidade}`;
}

/** Valores de produção para o trimestre: suspenso sai da conta; impossibilitado conta como zero. */
export function valoresProducao(d: Pick<DadosTrimestre, "resultados" | "t">, l: LinhaGrade): (number | null)[] {
  return mesesDe(d).map((m) => {
    const r = resultadoDe(d, l, m);
    if (!r || r.situacao === "suspenso") return null;
    if (r.situacao === "impossibilitado") return 0;
    return r.valor;
  });
}

export function producaoDaLinha(d: Pick<DadosTrimestre, "resultados" | "t">, l: LinhaGrade): ResultadoProducao {
  return producaoTrimestre(l.item, valoresProducao(d, l));
}

export interface IgqMes {
  mes: string;
  pontos: number | null;
  lancados: number;
  esperados: number;
  pago: number | null;
  maximo: number;
  tabela: Faixa[];
}

/** IGQ de cada mês a partir dos resultados gravados (mesma conta de igq_do_trimestre). */
export function igqDoTrimestre(d: Pick<DadosTrimestre, "resultados" | "t" | "linhas" | "itens" | "quadros">): IgqMes[] {
  return mesesDe(d).flatMap((mes) => {
    const item = d.itens.find((i) => i.competencia === mes);
    const q = item && d.quadros.find((x) => x.id === item.quadro_id);
    if (!q || q.regime !== "igq") return [];
    const linhas = d.linhas.filter((l) => l.categoria === "igq" && l.porMes[mes]);
    if (!linhas.length) return [];
    const rs = linhas.map((l) => resultadoDe(d, l, mes));
    const lancados = rs.filter(Boolean).length;
    const pontos = rs.reduce((s, r) => s + (r?.pontos ?? 0), 0);
    return [{
      mes, pontos, lancados, esperados: linhas.length,
      pago: lancados === linhas.length ? valorFaixas(q.tabela_igq, pontos) : null,
      maximo: maximoFaixas(q.tabela_igq), tabela: q.tabela_igq,
    }];
  });
}

/** Frases dos apontamentos de desconto (seção 6). Sem valores em R$: esses vêm na fase de Descontos. */
export function apontamentos(d: Pick<DadosTrimestre, "resultados" | "t" | "linhas" | "itens" | "quadros">): string[] {
  const out: string[] = [];
  for (const l of d.linhas.filter((x) => x.tipo === "producao")) {
    const p = producaoDaLinha(d, l);
    if (p.percentual === null || p.cumprida) continue;
    out.push(
      `${l.nome}: ${formatar(p.percentual)}% da meta no trimestre (${formatar(p.total, 0)} de ${formatar(p.metaTrimestre, 0)}). ` +
        `Repasse de ${formatar(p.pago)}% de ${formatar(p.maximo)}%, com apontamento de ${formatar(p.desconto)} ponto(s) percentual(is)` +
        (p.compensavel ? ", passível de compensação nos termos do art. 15-A da Lei Estadual n.º 15.210/2013." : ", sem compensação (urgência e emergência)."),
    );
  }
  for (const g of igqDoTrimestre(d)) {
    if (g.pago === null || g.pago >= g.maximo) continue;
    out.push(`Índice Global de Qualidade de ${nomeMes(g.mes)}: ${formatar(g.pontos)} pontos, correspondente a ${formatar(g.pago)}% do valor global (máximo de ${formatar(g.maximo)}%).`);
  }
  for (const l of d.linhas.filter((x) => x.regime === "por_indicador" && x.categoria === "por_indicador")) {
    for (const m of mesesDe(d)) {
      const r = resultadoDe(d, l, m);
      if (!r || r.cumprida !== false) continue;
      out.push(`${l.nome} – ${nomeMes(m)}: ${textoStatus(r.situacao, false).toLowerCase()}${l.item.desconto_percentual !== null ? `, desconto de ${formatar(l.item.desconto_percentual)}%` : ""}.`);
    }
  }
  return out;
}

/** Sugestão de considerações finais (a CTAI revisa antes de usar). */
export function sugerirConsideracoes(d: Pick<DadosTrimestre, "resultados" | "t" | "linhas" | "itens" | "quadros">): string {
  const itens: string[] = [];
  for (const l of d.linhas.filter((x) => x.tipo === "producao")) {
    const p = producaoDaLinha(d, l);
    if (p.percentual === null) continue;
    if (!p.cumprida) itens.push(`- Recomenda-se à Unidade atenção ao indicador ${l.nome}, que alcançou ${formatar(p.percentual)}% da meta pactuada no trimestre.`);
    if (p.excedente > 0) itens.push(`- O indicador ${l.nome} apresentou produção acima de 115% da meta (${formatar(p.excedente, 0)} procedimentos excedentes no trimestre).`);
  }
  for (const l of d.linhas.filter((x) => x.tipo !== "producao")) {
    const falhas = mesesDe(d).filter((m) => resultadoDe(d, l, m)?.cumprida === false).map((m) => nomeMes(m));
    const impos = mesesDe(d).filter((m) => resultadoDe(d, l, m)?.situacao === "impossibilitado").map((m) => nomeMes(m));
    if (impos.length) itens.push(`- O indicador ${l.nome} ficou impossibilitado de análise em ${juntar(impos)}, o que equivale a meta não cumprida.`);
    else if (falhas.length) itens.push(`- O indicador ${l.nome} não atingiu a meta em ${juntar(falhas)}.`);
  }
  return itens.join("\n") || "- Todas as metas analisadas foram cumpridas no trimestre.";
}

const juntar = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);

/**
 * Diferenças da retificação: em retificação, última validação × o que está lançado agora;
 * já revalidado, penúltima × última (que é igual ao lançado).
 */
export function mudancas(d: Pick<DadosTrimestre, "versoes" | "linhas" | "resultados" | "t">): { item: string; onde: string; leia: string }[] {
  const ultima = d.versoes[d.versoes.length - (d.t.status === "validado" ? 2 : 1)];
  if (!ultima) return [];
  const antes = new Map(ultima.resultados.map((r) => [chaveResultado(r.quadro_item_id, r.componente_id, r.competencia), r]));
  const out: { item: string; onde: string; leia: string }[] = [];
  for (const l of d.linhas) {
    for (const m of mesesDe(d)) {
      const p = l.porMes[m];
      if (!p) continue;
      const k = chaveResultado(p.quadro_item_id, p.componente?.id ?? null, m);
      const a = antes.get(k);
      const b = resultadoDe(d, l, m);
      const ta = a ? textoComPontos(l, { ...a, valor: a.valor === null ? null : Number(a.valor), pontos: a.pontos === null || a.pontos === undefined ? null : Number(a.pontos) }) : "—";
      const tb = b ? textoComPontos(l, b) : "—";
      if (ta !== tb) out.push({ item: `${l.nome} – ${nomeMes(m)}`, onde: ta, leia: tb });
    }
  }
  return out;
}

function textoComPontos(l: LinhaGrade, r: Resultado): string {
  const base = textoResultado(l, r);
  return l.categoria === "igq" ? `${base} (${formatar(r.pontos ?? 0)} pontos)` : base;
}

export interface Identificacao {
  unidade: string;
  oss: string;
  contrato: string;
}

/** Junta tudo no formato do parecer técnico. */
export function dadosDoParecer(d: DadosTrimestre, id: Identificacao, numero: string, retificacao: boolean): DadosParecer {
  const meses = mesesDe(d);
  let n = 0;
  const producao: LinhaProducao[] = d.linhas.filter((l) => l.tipo === "producao").map((l) => {
    const p = producaoDaLinha(d, l);
    const rs = meses.map((m) => resultadoDe(d, l, m));
    const algumSuspenso = rs.some((r) => r?.situacao === "suspenso");
    return {
      numero: String(++n), nome: l.nome, especificacao: l.versao.nome !== l.nome ? l.versao.nome : "—",
      fonte: l.versao.fonte_verificacao || "SIMAS",
      metas: meses.map((m) => (l.porMes[m] ? l.item.meta_mensal : null)),
      valores: rs.map((r) => (r ? textoResultado(l, r) : "—")),
      percentual: p.percentual,
      status: p.percentual === null ? "Análise suspensa" : (p.cumprida ? "Meta cumprida" : "Meta não cumprida") + (algumSuspenso ? " (meses com análise suspensa fora do cálculo)" : ""),
    };
  });
  n = 0;
  const acompanhamento: LinhaAcompanhamento[] = d.linhas.filter((l) => l.tipo === "acompanhamento").map((l) => ({
    numero: String(++n), nome: l.nome, especificacao: l.versao.nome !== l.nome ? l.versao.nome : "—",
    meta: "Envio da informação", fonte: l.versao.fonte_verificacao || "Relatório assistencial",
    meses: meses.map((m) => {
      const r = resultadoDe(d, l, m);
      return r ? `${textoResultado(l, r)} · ${textoStatus(r.situacao, r.cumprida ?? null)}` : "—";
    }),
  }));
  n = 0;
  const qualidade: LinhaQualidade[] = d.linhas.filter((l) => l.categoria !== "quantitativo").map((l) => ({
    numero: String(++n), nome: l.nome, meta: l.componente?.meta_texto || "—",
    fonte: l.versao.fonte_verificacao || "Relatório assistencial",
    meses: meses.map((m) => {
      const r = resultadoDe(d, l, m);
      return {
        numerador: r?.numerador ?? null, denominador: r?.denominador ?? null, valor: textoResultado(l, r),
        pontosMax: l.componente?.pontos_max ?? null, pontos: r?.pontos ?? null,
        status: r ? textoStatus(r.situacao, r.cumprida ?? null) : "—",
        desconto: r && r.cumprida === false && l.item.desconto_percentual !== null ? `${formatar(l.item.desconto_percentual)}%` : "—",
      };
    }),
  }));
  const regime = d.quadros[0]?.regime ?? "igq";
  return {
    numeroParecer: numero, unidade: id.unidade, oss: id.oss, contrato: id.contrato,
    ano: d.t.ano, trimestre: d.t.trimestre, meses, regime,
    producao, acompanhamento, qualidade,
    igq: igqDoTrimestre(d).map((g) => ({ mes: g.mes, pontos: g.pontos, pago: g.pago })),
    maximoIgq: 100,
    apontamentos: apontamentos(d),
    textos: d.t.textos,
    retificacao: retificacao ? { justificativa: d.t.justificativa_retificacao ?? "", mudancas: mudancas(d) } : undefined,
    minuta: d.t.status !== "validado",
  };
}
