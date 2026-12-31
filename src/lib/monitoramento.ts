// Monitoramento (Fase 5): séries de resultados validados, semáforo, IGQ mensal, ranking
// e alertas por regras objetivas. A mesma entrada gera sempre a mesma leitura.
import { supabase } from "./supabase";
import type { Categoria, Componente, Faixa, Versao } from "./fichas";
import { carregarContratos, carregarItens, carregarQuadros, type ContratoResumo, type ItemDetalhado, type Quadro } from "./contratos";
import { carregarVersoes } from "./catalogo";
import { valorFaixas } from "./apuracao";

const MES3 = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-04-01" → "abr/26" */
export const mesCurto = (iso: string) => `${MES3[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;

export interface Ponto {
  contrato_id: string;
  competencia: string;
  quadro_item_id: string;
  indicador_id: string;
  componente_id: string | null;
  ficha_versao_id: string;
  numerador: number | null;
  denominador: number | null;
  valor: number | null;
  situacao: "apurado" | "impossibilitado" | "suspenso";
  motivo: string | null;
  condicao_zera: boolean;
  pontos: number | null;
  cumprida: boolean | null;
}

export type TipoSerie = "producao" | "acompanhamento" | "taxa" | "envio";
export type Estado = "ok" | "parcial" | "ruim" | "imp" | "susp" | "neutro";

export interface MesSerie extends Ponto {
  meta_mensal: number | null;
  estado: Estado;
}

export interface Serie {
  chave: string;
  contrato_id: string;
  indicador_id: string;
  ordem: number;
  /** posição no quadro do contrato, para listar na ordem do anexo */
  posicao: number;
  nome: string;
  categoria: Categoria;
  tipo: TipoSerie;
  unidade: string;
  casas: number;
  componente: Componente | null;
  meses: MesSerie[];
  /** competências em que a ficha mudou (quebra de série) */
  quebras: string[];
}

export interface Painel {
  desde: string;
  contratos: ContratoResumo[];
  tipos: { id: string; nome: string }[];
  quadros: Quadro[];
  itens: Record<string, ItemDetalhado>;
  versoes: Record<string, Versao>;
  pontos: Ponto[];
  series: Serie[];
  trimestres: { contrato_id: string; ano: number; trimestre: number; status: string; versao: number }[];
}

const n = (x: unknown) => (x === null || x === undefined ? null : Number(x));

export async function carregarPainel(desde: string, contrato?: string): Promise<Painel> {
  const [r, contratos, tipos, quadros, tri] = await Promise.all([
    supabase.rpc("monitoramento_resultados", { p_desde: desde, p_contrato: contrato ?? null }),
    carregarContratos(),
    supabase.from("tipos_servico").select("id, nome").order("nome"),
    carregarQuadros(contrato),
    supabase.from("trimestres").select("contrato_id, ano, trimestre, status, versao"),
  ]);
  if (r.error) throw r.error;
  if (tipos.error) throw tipos.error;
  if (tri.error) throw tri.error;
  const pontos: Ponto[] = ((r.data ?? []) as Ponto[]).map((p) => ({
    ...p, numerador: n(p.numerador), denominador: n(p.denominador), valor: n(p.valor), pontos: n(p.pontos),
  }));
  const quadroIds = [...new Set(quadros.map((q) => q.id))];
  const porQuadro = await carregarItens(quadroIds);
  const itens: Record<string, ItemDetalhado> = {};
  for (const l of Object.values(porQuadro).flat()) itens[l.id!] = l;
  const vs = await carregarVersoes({ ids: [...new Set(Object.values(itens).map((i) => i.ficha_versao_id))] });
  const versoes = Object.fromEntries(vs.map((v) => [v.id, v]));
  return {
    desde, contratos, tipos: (tipos.data ?? []) as Painel["tipos"], quadros, itens, versoes, pontos,
    series: montarSeries(pontos, itens, versoes),
    trimestres: (tri.data ?? []) as Painel["trimestres"],
  };
}

export function tipoDaSerie(item: ItemDetalhado, c: Componente | null): TipoSerie {
  if (item.categoria === "quantitativo") return item.valorado ? "producao" : "acompanhamento";
  return c?.tipo_regra === "envio" ? "envio" : "taxa";
}

export function estadoDoMes(s: Pick<Serie, "tipo" | "categoria" | "componente">, p: Ponto, meta: number | null): Estado {
  if (p.situacao === "impossibilitado") return "imp";
  if (p.situacao === "suspenso") return "susp";
  if (s.tipo === "producao") {
    if (p.valor === null || !meta) return "neutro";
    const pct = (p.valor / meta) * 100;
    return pct >= 100 ? "ok" : pct >= 85 ? "parcial" : "ruim";
  }
  if (s.categoria === "igq" && s.componente?.pontos_max) {
    const pts = p.pontos ?? 0;
    return pts >= s.componente.pontos_max ? "ok" : pts > 0 ? "parcial" : "ruim";
  }
  if (p.cumprida === null) return "neutro";
  return p.cumprida ? "ok" : "ruim";
}

export function montarSeries(pontos: Ponto[], itens: Record<string, ItemDetalhado>, versoes: Record<string, Versao>): Serie[] {
  const mapa = new Map<string, Serie>();
  for (const p of [...pontos].sort((a, b) => a.competencia.localeCompare(b.competencia))) {
    const item = itens[p.quadro_item_id];
    if (!item) continue;
    const c = p.componente_id ? item.comps.find((x) => x.id === p.componente_id) ?? null : null;
    const ordem = c?.ordem ?? 0;
    const chave = `${p.contrato_id}|${p.indicador_id}|${ordem}`;
    const v = versoes[item.ficha_versao_id];
    let s = mapa.get(chave);
    if (!s) {
      s = {
        chave, contrato_id: p.contrato_id, indicador_id: p.indicador_id, ordem, posicao: item.ordem * 10 + ordem,
        nome: item.nome_curto + (c?.rotulo ? ` · ${c.rotulo}` : ""), categoria: item.categoria, tipo: tipoDaSerie(item, c),
        unidade: v?.unidade_medida ?? "", casas: v?.casas_decimais ?? 2, componente: c, meses: [], quebras: [],
      };
      mapa.set(chave, s);
    }
    const anterior = s.meses[s.meses.length - 1];
    if (anterior && anterior.ficha_versao_id !== p.ficha_versao_id) s.quebras.push(p.competencia);
    // o componente mais recente define a meta exibida
    s.componente = c ?? s.componente;
    s.nome = item.nome_curto + (c?.rotulo ? ` · ${c.rotulo}` : "");
    s.meses.push({ ...p, meta_mensal: item.meta_mensal, estado: estadoDoMes(s, p, item.meta_mensal) });
  }
  return [...mapa.values()].sort((a, b) => a.contrato_id.localeCompare(b.contrato_id) || a.posicao - b.posicao);
}

// ---------------------------------------------------------------------
// IGQ mensal e ranking
// ---------------------------------------------------------------------

export interface IgqMes {
  competencia: string;
  pontos: number;
  pago: number | null;
  tabela: Faixa[];
}

export function igqMensal(p: Pick<Painel, "pontos" | "itens" | "quadros">, contrato: string): IgqMes[] {
  const porMes = new Map<string, { pontos: number; quadro: string }>();
  for (const x of p.pontos) {
    if (x.contrato_id !== contrato) continue;
    const item = p.itens[x.quadro_item_id];
    if (!item || item.categoria !== "igq") continue;
    const m = porMes.get(x.competencia) ?? { pontos: 0, quadro: item.quadro_id! };
    m.pontos += x.pontos ?? 0;
    porMes.set(x.competencia, m);
  }
  return [...porMes.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([competencia, m]) => {
      const q = p.quadros.find((y) => y.id === m.quadro);
      if (!q || q.regime !== "igq") return [];
      return [{ competencia, pontos: Math.round(m.pontos * 100) / 100, pago: valorFaixas(q.tabela_igq, m.pontos), tabela: q.tabela_igq }];
    });
}

export interface PosicaoRanking {
  contrato: ContratoResumo;
  ano: number;
  trimestre: number;
  /** IGQ médio do trimestre (regime IGQ) ou % de metas de qualidade cumpridas (regime anterior) */
  nota: number;
  regime: "igq" | "por_indicador";
  meses: number[];
}

const triDe = (comp: string) => ({ ano: Number(comp.slice(0, 4)), tri: Math.ceil(Number(comp.slice(5, 7)) / 3) });

/** Último trimestre completo e validado de cada contrato, agrupado por tipo de serviço (emergenciais à parte). */
export function ranking(p: Painel): { grupo: string; posicoes: PosicaoRanking[] }[] {
  const posicoes: PosicaoRanking[] = [];
  for (const c of p.contratos) {
    const doContrato = p.series.filter((s) => s.contrato_id === c.id);
    if (!doContrato.length) continue;
    const igq = igqMensal(p, c.id);
    // trimestres com os 3 meses de IGQ
    const porTri = new Map<string, IgqMes[]>();
    for (const g of igq) {
      const t = triDe(g.competencia);
      const k = `${t.ano}-${t.tri}`;
      porTri.set(k, [...(porTri.get(k) ?? []), g]);
    }
    const completos = [...porTri.entries()].filter(([, ms]) => ms.length === 3).sort(([a], [b]) => b.localeCompare(a, undefined, { numeric: true }));
    if (completos.length) {
      const [k, ms] = completos[0];
      const [ano, tri] = k.split("-").map(Number);
      posicoes.push({ contrato: c, ano, trimestre: tri, nota: Math.round((ms.reduce((s, m) => s + m.pontos, 0) / 3) * 100) / 100, regime: "igq", meses: ms.map((m) => m.pontos) });
      continue;
    }
    // regime anterior: % de metas de qualidade cumpridas no último trimestre com dado
    const qual = doContrato.filter((s) => s.categoria === "por_indicador");
    const comps = [...new Set(qual.flatMap((s) => s.meses.map((m) => m.competencia)))].sort();
    if (!comps.length) continue;
    const ult = triDe(comps[comps.length - 1]);
    const doTri = qual.flatMap((s) => s.meses.filter((m) => triDe(m.competencia).ano === ult.ano && triDe(m.competencia).tri === ult.tri));
    const avaliadas = doTri.filter((m) => m.cumprida !== null || m.situacao === "impossibilitado");
    if (!avaliadas.length) continue;
    const pct = (avaliadas.filter((m) => m.cumprida === true).length / avaliadas.length) * 100;
    posicoes.push({ contrato: c, ano: ult.ano, trimestre: ult.tri, nota: Math.round(pct * 100) / 100, regime: "por_indicador", meses: [] });
  }
  const grupos = new Map<string, PosicaoRanking[]>();
  for (const x of posicoes) {
    const g =
      x.regime === "por_indicador" || x.contrato.modelo === "emergencial"
        ? "Contratos no modelo anterior / emergenciais (% de metas de qualidade cumpridas)"
        : p.tipos.find((t) => t.id === x.contrato.unidade?.tipo_servico_id)?.nome ?? "Sem tipo de serviço";
    grupos.set(g, [...(grupos.get(g) ?? []), x]);
  }
  return [...grupos.entries()]
    .map(([grupo, ps]) => ({ grupo, posicoes: ps.sort((a, b) => b.nota - a.nota) }))
    .sort((a, b) => (a.grupo.startsWith("Contratos no modelo") ? 1 : b.grupo.startsWith("Contratos no modelo") ? -1 : a.grupo.localeCompare(b.grupo)));
}

// ---------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------

export type TipoAlerta = "persistente" | "infeccoes" | "escondido" | "salto" | "rede" | "folgada" | "sem_diferenciacao" | "lacuna";
export const TIPOS_ALERTA: Record<TipoAlerta, { rotulo: string; regra: string }> = {
  persistente: { rotulo: "Fora da meta de forma persistente", regra: "Fora da meta em 3 ou mais dos últimos 6 meses validados." },
  infeccoes: { rotulo: "Infecções no mesmo mês", regra: "Dois ou mais indicadores de infecção da mesma unidade fora da meta no mesmo mês." },
  escondido: { rotulo: "Sinal escondido", regra: "Cumpre a meta, mas o dado foge do plausível: valor negativo, zero contínuo por 12 meses ou o mesmo denominador em meses seguidos." },
  salto: { rotulo: "Queda ou salto abrupto", regra: "O último mês se afasta mais de 3 desvios da média dos 6 meses anteriores." },
  rede: { rotulo: "Sinal de rede", regra: "O mesmo indicador fora da meta em 3 ou mais unidades no mesmo mês." },
  folgada: { rotulo: "Meta folgada", regra: "Todas as unidades (3 ou mais) abaixo da metade do limite por 12 meses: sugere recalibrar." },
  sem_diferenciacao: { rotulo: "Indicador sem poder de diferenciação", regra: "Cumprimento de 100% na rede (3 ou mais unidades, 6 meses ou mais): sugere evoluir o indicador." },
  lacuna: { rotulo: "Trimestre sem validação", regra: "Trimestre encerrado, com prazo de entrega vencido, ainda sem validação da CTAI." },
};

export interface Alerta {
  tipo: TipoAlerta;
  gravidade: "alta" | "media" | "info";
  contrato_id: string | null;
  indicador_id?: string;
  serie?: string;
  competencia?: string;
  titulo: string;
  detalhe: string;
}

const media = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const desvio = (xs: number[]) => {
  const m = media(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
};
const fmt = (v: number | null, casas = 2) => (v === null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: casas }));
const RE_INFECCAO = /infec|pneumonia|sepse/i;

/** Data aproximada a partir da qual o trimestre já deveria estar validado (prazo do 3º mês + 10 dias). */
export function limiteValidacao(ano: number, tri: number): Date {
  return new Date(ano, tri * 3, 30);
}

export function alertas(p: Painel, hoje = new Date()): Alerta[] {
  const out: Alerta[] = [];
  const nomeContrato = (id: string) => {
    const c = p.contratos.find((x) => x.id === id);
    return c?.unidade?.sigla || c?.unidade?.nome || "Unidade";
  };

  for (const s of p.series) {
    const u = nomeContrato(s.contrato_id);
    const apurados = s.meses.filter((m) => m.situacao === "apurado");
    // 1. persistente
    if (s.tipo !== "producao") {
      const ult6 = s.meses.slice(-6);
      const fora = ult6.filter((m) => m.cumprida === false);
      if (fora.length >= 3) {
        out.push({
          tipo: "persistente", gravidade: "alta", contrato_id: s.contrato_id, indicador_id: s.indicador_id, serie: s.chave, competencia: ult6[ult6.length - 1].competencia,
          titulo: `${u}: ${s.nome}`, detalhe: `Fora da meta em ${fora.length} dos últimos ${ult6.length} meses validados (${fora.map((m) => mesCurto(m.competencia)).join(", ")}).`,
        });
      }
    }
    if (s.tipo === "taxa" || s.tipo === "producao") {
      // 3a. negativo
      const neg = apurados.filter((m) => m.valor !== null && m.valor < 0);
      if (neg.length) {
        out.push({
          tipo: "escondido", gravidade: "media", contrato_id: s.contrato_id, indicador_id: s.indicador_id, serie: s.chave, competencia: neg[neg.length - 1].competencia,
          titulo: `${u}: ${s.nome}`, detalhe: `Valor negativo em ${neg.map((m) => `${mesCurto(m.competencia)} (${fmt(m.valor, s.casas)})`).join(", ")}: fora do plausível, mesmo que a meta conste como cumprida.`,
        });
      }
      // 3b. zero contínuo por 12 meses
      const ult12 = apurados.slice(-12);
      if (ult12.length >= 12 && ult12.every((m) => m.valor === 0)) {
        out.push({
          tipo: "escondido", gravidade: "info", contrato_id: s.contrato_id, indicador_id: s.indicador_id, serie: s.chave, competencia: ult12[11].competencia,
          titulo: `${u}: ${s.nome}`, detalhe: "Resultado zero em todos os últimos 12 meses: vale checar se o evento está sendo registrado.",
        });
      }
      // 3c. mesmo denominador em meses seguidos
      for (let i = apurados.length - 1; i > 0; i--) {
        const a = apurados[i - 1];
        const b = apurados[i];
        const seguidos = Number(b.competencia.slice(5, 7)) - Number(a.competencia.slice(5, 7)) === 1 || (a.competencia.slice(5, 7) === "12" && b.competencia.slice(5, 7) === "01");
        if (seguidos && b.denominador && b.denominador > 0 && a.denominador === b.denominador) {
          out.push({
            tipo: "escondido", gravidade: "media", contrato_id: s.contrato_id, indicador_id: s.indicador_id, serie: s.chave, competencia: b.competencia,
            titulo: `${u}: ${s.nome}`, detalhe: `Mesmo denominador (${fmt(b.denominador, 0)}) em ${mesCurto(a.competencia)} e ${mesCurto(b.competencia)}. Pode estar certo, mas merece checagem.`,
          });
          break;
        }
      }
      // 4. salto
      const vals = apurados.filter((m) => m.valor !== null);
      if (vals.length >= 7) {
        const base = vals.slice(-7, -1).map((m) => m.valor!);
        const ult = vals[vals.length - 1];
        const sd = desvio(base);
        const mu = media(base);
        if (sd > 0 && Math.abs(ult.valor! - mu) > 3 * sd) {
          out.push({
            tipo: "salto", gravidade: "media", contrato_id: s.contrato_id, indicador_id: s.indicador_id, serie: s.chave, competencia: ult.competencia,
            titulo: `${u}: ${s.nome}`, detalhe: `${mesCurto(ult.competencia)}: ${fmt(ult.valor, s.casas)}, ${ult.valor! > mu ? "acima" : "abaixo"} da média dos 6 meses anteriores (${fmt(mu, s.casas)}) em mais de 3 desvios.`,
          });
        }
      }
    }
  }

  // 2. infecções no mesmo mês
  const porContratoMes = new Map<string, Serie[]>();
  for (const s of p.series.filter((x) => RE_INFECCAO.test(x.nome))) {
    for (const m of s.meses.filter((x) => x.cumprida === false && x.situacao === "apurado")) {
      const k = `${s.contrato_id}|${m.competencia}`;
      porContratoMes.set(k, [...(porContratoMes.get(k) ?? []), s]);
    }
  }
  const porContrato = new Map<string, { comp: string; ss: Serie[] }[]>();
  for (const [k, ss] of porContratoMes) {
    if (ss.length < 2) continue;
    const [contrato, comp] = k.split("|");
    porContrato.set(contrato, [...(porContrato.get(contrato) ?? []), { comp, ss }]);
  }
  for (const [contrato, ocorr] of porContrato) {
    ocorr.sort((a, b) => b.comp.localeCompare(a.comp));
    const nomes = [...new Set(ocorr.flatMap((o) => o.ss.map((s) => s.nome)))];
    out.push({
      tipo: "infeccoes", gravidade: "alta", contrato_id: contrato, competencia: ocorr[0].comp,
      titulo: `${nomeContrato(contrato)}: infecções fora da meta no mesmo mês em ${ocorr.length} mês(es)`,
      detalhe: `${ocorr.map((o) => `${mesCurto(o.comp)} (${o.ss.length})`).join(", ")}. Indicadores: ${nomes.join("; ")}.`,
    });
  }

  // 5 a 7. sinais de rede (por indicador e meta)
  const porIndicador = new Map<string, Serie[]>();
  for (const s of p.series) {
    const k = `${s.indicador_id}|${s.ordem}`;
    porIndicador.set(k, [...(porIndicador.get(k) ?? []), s]);
  }
  for (const [, ss] of porIndicador) {
    const nome = ss[0].nome;
    // 5. rede: mesmo mês, 3+ unidades fora
    const porMes = new Map<string, Serie[]>();
    for (const s of ss) for (const m of s.meses.filter((x) => x.cumprida === false)) porMes.set(m.competencia, [...(porMes.get(m.competencia) ?? []), s]);
    const meses = [...porMes.entries()].filter(([, x]) => x.length >= 3).sort(([a], [b]) => b.localeCompare(a));
    if (meses.length) {
      const [comp, us] = meses[0];
      out.push({
        tipo: "rede", gravidade: "alta", contrato_id: null, indicador_id: ss[0].indicador_id, competencia: comp,
        titulo: `${nome}: ${us.length} unidades fora da meta em ${mesCurto(comp)}`,
        detalhe: `${us.map((s) => nomeContrato(s.contrato_id)).join(", ")}.${meses.length > 1 ? ` Aconteceu em ${meses.length} meses do período.` : ""}`,
      });
    }
    if (ss.length < 3) continue;
    // 6. meta folgada
    const c = ss[0].componente;
    if (c && c.tipo_regra === "tudo_ou_nada" && (c.operador === "<=" || c.operador === "<") && c.valor && c.valor > 0) {
      const todos12 = ss.every((s) => {
        const u12 = s.meses.filter((m) => m.situacao === "apurado").slice(-12);
        return u12.length >= 12 && u12.every((m) => m.valor !== null && m.valor < c.valor! / 2);
      });
      if (todos12) {
        out.push({
          tipo: "folgada", gravidade: "info", contrato_id: null, indicador_id: ss[0].indicador_id,
          titulo: `${nome}: meta folgada`, detalhe: `As ${ss.length} unidades ficaram abaixo da metade do limite (${fmt(c.valor)}) em todos os últimos 12 meses. Sugere recalibrar a meta.`,
        });
      }
    }
    // 7. sem diferenciação
    if (ss.every((s) => s.meses.length >= 6 && s.meses.every((m) => m.cumprida === true))) {
      out.push({
        tipo: "sem_diferenciacao", gravidade: "info", contrato_id: null, indicador_id: ss[0].indicador_id,
        titulo: `${nome}: 100% de cumprimento na rede`, detalhe: `Todas as ${ss.length} unidades cumpriram em todos os meses do período. O indicador não diferencia as unidades; vale avaliar evoluir a meta ou o indicador.`,
      });
    }
  }

  // 8. lacunas
  const desde = new Date(`${p.desde}T00:00:00`);
  for (const c of p.contratos) {
    const qs = p.quadros.filter((q) => q.contrato_id === c.id && q.status !== "rascunho" && q.vigencia_inicio);
    if (!qs.length) continue;
    const primeiro = Math.min(...qs.map((q) => new Date(`${q.vigencia_inicio}T00:00:00`).getTime()));
    const inicio = new Date(Math.max(desde.getTime(), primeiro));
    let ano = inicio.getFullYear();
    let tri = Math.floor(inicio.getMonth() / 3) + 1;
    const faltam: string[] = [];
    while (limiteValidacao(ano, tri) < hoje) {
      const t = p.trimestres.find((x) => x.contrato_id === c.id && x.ano === ano && x.trimestre === tri);
      if (!t || t.versao < 1) faltam.push(`${tri}º/${ano}`);
      tri++;
      if (tri > 4) {
        tri = 1;
        ano++;
      }
    }
    if (faltam.length) {
      out.push({
        tipo: "lacuna", gravidade: "media", contrato_id: c.id,
        titulo: `${nomeContrato(c.id)}: ${faltam.length} trimestre(s) sem validação`,
        detalhe: `Trimestres: ${faltam.join(", ")}. O painel só mostra dado validado.`,
      });
    }
  }

  const peso = { alta: 0, media: 1, info: 2 };
  return out.sort((a, b) => peso[a.gravidade] - peso[b.gravidade] || (b.competencia ?? "").localeCompare(a.competencia ?? ""));
}

/** Últimos N meses, terminando no mês passado: "AAAA-MM-01". */
export function mesesAte(hoje: Date, quantos: number): string[] {
  const out: string[] = [];
  for (let k = quantos; k >= 1; k--) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - k, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`);
  }
  return out;
}

export function formatarValor(s: Pick<Serie, "tipo" | "unidade" | "casas">, m: Pick<Ponto, "valor" | "situacao">): string {
  if (m.situacao === "impossibilitado") return "Imp.";
  if (m.situacao === "suspenso") return "Susp.";
  if (m.valor === null) return "—";
  if (s.tipo === "envio" || s.tipo === "acompanhamento") return m.valor === 1 ? "Env." : m.valor === 0 ? "Não" : fmt(m.valor, 0);
  return fmt(m.valor, s.tipo === "producao" ? 0 : s.casas) + (s.unidade.includes("%") ? "%" : "");
}
