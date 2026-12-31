// Importação de pareceres CTAI em PDF: lê as tabelas (Quadros 01, 02, 03…) a partir
// da posição de cada pedaço de texto na página e sugere como cada bloco vira lançamento.
// Tudo aqui é função pura: recebe os pedaços de texto e devolve estruturas.
import type { Motivo, Situacao } from "./apuracao";
import { calcularValor, fator, pontosLancamento } from "./apuracao";
import type { LinhaGrade } from "./fiscalizacao";

/** Pedaço de texto do PDF: página, posição (y cresce para baixo), largura e texto. */
export interface Pedaco {
  p: number;
  x: number;
  y: number;
  w: number;
  s: string;
}

export const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const mesDe = (s: string): number | null => {
  const t = semAcento(s.trim().replace(/[:.]$/, ""));
  const i = MESES.findIndex((m) => semAcento(m) === t);
  return i < 0 ? null : i + 1;
};

const RE_NUMERO = /^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?\s?%?$/;
export function lerNumeroPdf(s: string): { n: number; pct: boolean } | null {
  const t = s.trim();
  if (!RE_NUMERO.test(t)) return null;
  const pct = t.endsWith("%");
  const limpo = t.replace(/\s|%/g, "");
  const n = Number(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo.replace(/\./g, ""));
  return Number.isFinite(n) ? { n, pct } : null;
}

const RE_CODIGO = /^\d{1,2}(\.\d{1,2}){0,3}$/;
const ehCabecalhoOuRodape = (s: string) => /SEI\/GOVPE|sei\.pe\.gov\.br|^\d{2}\/\d{2}\/\d{4},\s\d{2}:\d{2}$|^\d+\/\d+$/.test(s.trim());

/** Junta pedaços colados (ligaduras "pro fi ssional") e descarta cabeçalho/rodapé do SEI. */
export function prepararPedacos(itens: Pedaco[]): Pedaco[] {
  const ordem = itens
    .filter((i) => i.s.trim() && !ehCabecalhoOuRodape(i.s))
    .sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x);
  const out: Pedaco[] = [];
  for (const i of ordem) {
    const u = out[out.length - 1];
    if (u && u.p === i.p && Math.abs(u.y - i.y) < 1.5 && i.x - (u.x + u.w) < 1.2 && i.x >= u.x && !lerNumeroPdf(i.s)) {
      u.s = u.s + i.s;
      u.w = i.x + i.w - u.x;
    } else out.push({ ...i, s: i.s.trim() });
  }
  return out;
}

export interface Metadados {
  numero: string | null;
  ano: number | null;
  trimestre: number | null;
  contrato: string | null;
  unidade: string | null;
}

export function lerMetadados(texto: string): Metadados {
  const t = texto.replace(/\s+/g, " ");
  const numero = t.match(/PARECER\s+(?:T[ÉE]CNICO\s+)?CTAI\s+N\s*[º°.o]*\s*\.?\s*(\d{1,4}\s*\/\s*\d{4})/i)?.[1]?.replace(/\s/g, "") ?? null;
  let ano: number | null = null;
  let trimestre: number | null = null;
  const per = t.match(/Per[ií]odo\s+analisado:?\s*([A-Za-zçÇ]+)\s+a\s+([A-Za-zçÇ]+)\s+de\s+(\d{4})/i);
  if (per && mesDe(per[1])) {
    ano = Number(per[3]);
    trimestre = Math.ceil(mesDe(per[1])! / 3);
  } else {
    const q = t.match(/(\d)\s*[º°o]\s*trimestre\s+de\s+(\d{4})/i);
    if (q) {
      trimestre = Number(q[1]);
      ano = Number(q[2]);
    }
  }
  const contrato = t.match(/Contrato\s+de\s+Gest[ãa]o\s+n\s*[º°.o]*\s*\.?\s*(\d{1,4}\s*\/\s*\d{4})/i)?.[1]?.replace(/\s/g, "") ?? null;
  const unidade = t.match(/Unidade(?:\s+de\s+Sa[úu]de)?:\s*([^;]{3,120});/i)?.[1]?.trim() ?? null;
  return { numero, ano, trimestre, contrato, unidade };
}

export interface ColunaExtraida {
  x: number;
  rotulo: string;
  percentual: boolean;
  /** valor por linha (mês) do bloco; null onde a célula está vazia */
  valores: (number | null)[];
}

export interface LinhaExtraida {
  mes: number;
  competencia: string;
  impossibilitado: boolean;
  enviado: boolean | null;
  semOcorrencia: boolean;
  texto: string;
}

export interface Bloco {
  id: string;
  quadro: string | null;
  codigo: string;
  parte: number;
  titulo: string;
  linhas: LinhaExtraida[];
  colunas: ColunaExtraida[];
}

interface Ancora {
  p: number;
  y: number;
  x: number;
  w: number;
  mes: number;
  ordem: number;
}

/** Encontra as tabelas mensais: cada sequência de meses (na coluna Período) vira um bloco. */
export function lerBlocos(itensBrutos: Pedaco[], ano: number): Bloco[] {
  const itens = prepararPedacos(itensBrutos);
  itens.forEach((i, k) => ((i as Pedaco & { k: number }).k = k));
  const pos = (i: Pedaco) => (i as Pedaco & { k: number }).k;

  const ancoras: Ancora[] = itens
    .filter((i) => i.x < 160 && mesDe(i.s) !== null)
    .map((i) => ({ p: i.p, y: i.y, x: i.x, w: i.w, mes: mesDe(i.s)!, ordem: pos(i) }));
  const cabecalhos = itens.filter((i) => /^Per[ií]odo$/i.test(i.s) && i.x < 160);
  const titulosQuadro = itens.filter((i) => /^(Quadro|Tabela)\s*0?\d+/i.test(i.s));
  const codigos = itens.filter((i) => i.x < 160 && RE_CODIGO.test(i.s));

  // 1) agrupa as âncoras em blocos
  const grupos: Ancora[][] = [];
  for (const a of ancoras) {
    const g = grupos[grupos.length - 1];
    const u = g?.[g.length - 1];
    const cabEntre = u && cabecalhos.some((c) => pos(c) > u.ordem && pos(c) < a.ordem);
    const longe = u && (a.p !== u.p ? a.p - u.p > 1 : a.y - u.y > 140);
    if (!g || a.mes <= u!.mes || cabEntre || longe) grupos.push([a]);
    else g.push(a);
  }

  const blocos: Bloco[] = [];
  let anterior: { codigo: string; fim: number; limites: [number, number] | null } | null = null;
  for (const g of grupos) {
    if (g.length < 2 && !(g.length === 1 && g[0].mes % 3 === 1)) {
      // um mês solto no meio do texto não é tabela
      continue;
    }
    const inicio = g[0].ordem;
    // "Quadro 03" → "3"; "Tabela 02" (apontamentos de desconto) → "T2", que não vira lançamento
    const tq = [...titulosQuadro].reverse().find((t) => pos(t) < inicio)?.s.match(/(Quadro|Tabela)\s*0?(\d+)/i);
    const quadro = tq ? (/tabela/i.test(tq[1]) ? "T" : "") + tq[2] : null;

    // faixas verticais de cada linha (mês), por página
    const faixas = g.map((a, i) => {
      const ant = g[i - 1] && g[i - 1].p === a.p ? g[i - 1] : null;
      const prox = g[i + 1] && g[i + 1].p === a.p ? g[i + 1] : null;
      const meiaCima = ant ? (a.y - ant.y) / 2 : prox ? (prox.y - a.y) / 2 : 14;
      const meiaBaixo = prox ? (prox.y - a.y) / 2 : ant ? (a.y - ant.y) / 2 : 14;
      return { p: a.p, de: a.y - meiaCima, ate: a.y + meiaBaixo };
    });
    const xPeriodoFim = Math.max(...g.map((a) => a.x + a.w));
    const naFaixa = (i: Pedaco) => faixas.findIndex((f) => f.p === i.p && i.y >= f.de && i.y < f.ate);

    // cabeçalho da tabela: a linha com "Indicador" logo acima do bloco
    const cab = [...itens].reverse().find((i) => pos(i) < inicio && /^Indicador$/i.test(i.s) && i.p === g[0].p && g[0].y - i.y < 260);
    let limites: [number, number] | null = null;
    let itensCab: Pedaco[] = [];
    if (cab) {
      itensCab = itens.filter((i) => i.p === cab.p && i.y >= cab.y - 22 && i.y <= cab.y + 30 && pos(i) < inicio && !lerNumeroPdf(i.s));
      const direita = itensCab.filter((i) => i.y > cab.y - 14 && i.x > cab.x + cab.w + 8).map((i) => i.x);
      limites = [xPeriodoFim + 2, direita.length ? Math.min(...direita) - 4 : cab.x + 160];
    } else if (anterior?.limites) limites = anterior.limites;

    // conteúdo das faixas
    const doBloco = itens.filter((i) => naFaixa(i) >= 0 && i.x > xPeriodoFim + 2);
    const numericos = doBloco
      .map((i) => ({ i, v: lerNumeroPdf(i.s), f: naFaixa(i) }))
      .filter((x) => x.v !== null);

    // colunas: agrupa os números pelo centro horizontal
    type Num = (typeof numericos)[number];
    const montarColunas = (nums: Num[]): ColunaExtraida[] => {
      const cols: { x: number; itens: Num[] }[] = [];
      for (const n of [...nums].sort((a, b) => a.i.x + a.i.w / 2 - (b.i.x + b.i.w / 2))) {
        const cx = n.i.x + n.i.w / 2;
        const c = cols.find((c) => Math.abs(c.x - cx) < 20);
        if (c) c.itens.push(n);
        else cols.push({ x: cx, itens: [n] });
      }
      // números dentro da coluna "Indicador" (ex.: "30" de "30 dias") não são dado
      return cols
        .filter((c) => !(limites && c.x < limites[1] && c.itens.length < g.length))
        .map((c) => {
          const valores = g.map((_, f) => c.itens.find((n) => n.f === f)?.v?.n ?? null);
          const rotulo = itensCab
            .filter((h) => h.x <= c.x + 22 && h.x + h.w >= c.x - 22)
            .sort((a, b) => a.y - b.y || a.x - b.x)
            .map((h) => h.s)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
          return { x: Math.round(c.x), rotulo, percentual: c.itens.some((n) => n.v!.pct), valores };
        });
    };

    // título do indicador: textos na coluna "Indicador"
    const titulo = limites
      ? doBloco
          .filter((i) => i.x >= limites![0] && i.x < limites![1] && !lerNumeroPdf(i.s))
          .sort((a, b) => a.p - b.p || a.y - b.y || a.x - b.x)
          .map((i) => i.s)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim()
      : "";

    // Sub-linhas: um mês com duas linhas de números (ex.: grupos A e B da mesma ficha)
    const foraIndicador = numericos.filter((n) => !(limites && n.i.x + n.i.w <= limites[1]));
    const alturas = g.map((_, f) => {
      const ys: number[] = [];
      for (const n of foraIndicador.filter((n) => n.f === f).sort((a, b) => a.i.y - b.i.y)) {
        if (!ys.length || n.i.y - ys[ys.length - 1] > 3) ys.push(n.i.y);
      }
      return ys;
    });
    const r = Math.max(1, ...alturas.map((a) => a.length));
    const comR = alturas.filter((a) => a.length === r).length;
    const partes: { nums: Num[]; sub: string }[] =
      r >= 2 && r <= 4 && comR >= Math.ceil((g.length * 2) / 3)
        ? Array.from({ length: r }, (_, k) => ({
            nums: numericos.filter((n) => {
              const a = alturas[n.f];
              if (a.length !== r) return k === 0;
              const idx = a.reduce((m, y, j) => (Math.abs(y - n.i.y) < Math.abs(a[m] - n.i.y) ? j : m), 0);
              return idx === k;
            }),
            sub: (() => {
              const f = alturas.findIndex((a) => a.length === r);
              const y = alturas[f][k];
              return doBloco
                .filter((i) => naFaixa(i) === f && Math.abs(i.y - y) < 4 && !lerNumeroPdf(i.s) && (!limites || i.x >= limites[0]))
                .sort((a, b) => a.x - b.x)
                .map((i) => i.s)
                .join(" ")
                .trim();
            })(),
          }))
        : [{ nums: numericos, sub: "" }];

    const linhas: LinhaExtraida[] = g.map((a, f) => {
      const t = semAcento(doBloco.filter((i) => naFaixa(i) === f && !lerNumeroPdf(i.s)).map((i) => i.s).join(" "));
      // "Relatório enviado à SES" (fonte de verificação) não conta: só o status do mês
      const enviado = /nao enviad|nao envio|nao apresent|fora do prazo/.test(t) ? false : /enviad[oa] no prazo|apresentad[oa] no prazo/.test(t) ? true : null;
      return {
        mes: a.mes,
        competencia: `${ano}-${String(a.mes).padStart(2, "0")}-01`,
        impossibilitado: /impossibilitad/.test(t),
        enviado,
        semOcorrencia: /sem ocorrencia/.test(t),
        texto: t.slice(0, 300),
      };
    });

    // código do item (1.1, 3.1.2…): o que estiver ao lado das linhas; senão, continua o anterior
    const cod = codigos
      .filter((c) => c.x + c.w < g[0].x && pos(c) > (anterior?.fim ?? -1) && g.some((a) => a.p === c.p && Math.abs(a.y - c.y) <= 40))
      .sort((a, b) => Math.abs(a.y - g[Math.floor(g.length / 2)].y) - Math.abs(b.y - g[Math.floor(g.length / 2)].y))[0];
    let codigo = cod?.s ?? "";
    let parte = 1;
    if (!codigo && anterior && !cabecalhos.some((c) => pos(c) > anterior!.fim && pos(c) < inicio)) {
      codigo = anterior.codigo;
    }
    const mesmos = blocos.filter((b) => b.codigo && b.codigo === codigo && b.quadro === quadro);
    if (codigo && mesmos.length) parte = mesmos.length + 1;
    // o código pode estar na 2ª parte (centralizado): a 1ª parte sem código herda
    if (cod && blocos.length && !blocos[blocos.length - 1].codigo && blocos[blocos.length - 1].quadro === quadro) {
      const b = blocos[blocos.length - 1];
      b.codigo = cod.s;
      parte = 2;
      if (!b.titulo) b.titulo = titulo;
    }

    partes.forEach((pt, k) => {
      blocos.push({
        id: `${quadro ?? "?"}-${codigo || "s/n"}-${blocos.length}`, quadro, codigo, parte: parte + k,
        titulo: pt.sub ? `${titulo} · ${pt.sub}` : titulo, linhas, colunas: montarColunas(pt.nums),
      });
    });
    anterior = { codigo, fim: g[g.length - 1].ordem, limites };
  }
  return blocos;
}

// ---------------------------------------------------------------------
// Sugestões: qual linha do quadro e como ler os números
// ---------------------------------------------------------------------

const PARADAS = new Set(["de", "da", "do", "das", "dos", "e", "em", "a", "o", "as", "os", "por", "para", "com", "no", "na", "nos", "nas", "ao", "n", "numero", "total", "taxa", "indice", "percentual", "proporcao", "realizados", "realizadas"]);
export function palavras(s: string): Set<string> {
  return new Set(
    semAcento(s)
      .replace(/[^a-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !PARADAS.has(w))
      // radical grosseiro: "reinternações" e "reinternação" viram "reinte"
      .map((w) => w.slice(0, 6)),
  );
}
export function semelhanca(a: string, b: string): number {
  const A = palavras(a);
  const B = palavras(b);
  if (!A.size || !B.size) return 0;
  let comum = 0;
  for (const w of A) if (B.has(w)) comum++;
  return comum / Math.min(A.size, B.size);
}

export interface Leitura {
  modo: "valor" | "razao" | "envio" | "ignorar";
  colValor: number | null;
  colNum: number | null;
  colDen: number | null;
  /** coluna com o resultado do PDF (para conferir) */
  colRes: number | null;
  /** coluna com a pontuação atingida no PDF (para conferir) */
  colPontos: number | null;
}

const completa = (c: ColunaExtraida, b: Bloco) => b.linhas.every((l, i) => l.impossibilitado || l.semOcorrencia || c.valores[i] !== null);

export function sugerirLeitura(b: Bloco, alvo: LinhaGrade | null): Leitura {
  const vazio: Leitura = { modo: "ignorar", colValor: null, colNum: null, colDen: null, colRes: null, colPontos: null };
  if (!alvo) return vazio;
  const idx = b.colunas.map((_, i) => i);
  const rot = (i: number) => semAcento(b.colunas[i].rotulo);
  const colPontos = idx.find((i) => /atingid/.test(rot(i))) ?? null;
  const colMax = idx.find((i) => /max/.test(rot(i))) ?? null;

  if (alvo.tipo === "envio" || alvo.tipo === "acompanhamento") {
    if (alvo.tipo === "acompanhamento" && !b.linhas.some((l) => l.enviado !== null)) {
      // acompanhamento com número (ex.: consultas realizadas): guarda a quantidade
      const c = idx.filter((i) => completa(b.colunas[i], b) && !b.colunas[i].percentual);
      if (c.length) return { ...vazio, modo: "valor", colValor: c[c.length - 1] };
    }
    return { ...vazio, modo: "envio", colPontos };
  }
  if (alvo.tipo === "producao") {
    const c = idx.filter((i) => !b.colunas[i].percentual && completa(b.colunas[i], b));
    const prod = c.find((i) => /produ|alcan|realiz|resultado/.test(rot(i))) ?? c[c.length - 1] ?? null;
    return { ...vazio, modo: prod === null ? "ignorar" : "valor", colValor: prod };
  }
  // Qualidade (IGQ): as duas últimas colunas são pontuação máxima e atingida, mesmo sem rótulo
  let pts = colPontos;
  let mx = colMax;
  if (alvo.categoria === "igq" && b.colunas.length >= 2 && (pts === null || mx === null)) {
    const n = b.colunas.length;
    const inteiros = (i: number) => b.colunas[i].valores.every((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 100));
    if (inteiros(n - 1) && inteiros(n - 2)) {
      pts = pts ?? n - 1;
      mx = mx ?? n - 2;
    }
  }
  const cand = idx.filter((i) => i !== pts && i !== mx && completa(b.colunas[i], b));
  const f0 = fator(alvo.versao.unidade_medida);
  const confere = (i: number, j: number, r: number, fatores: number[]) =>
    b.linhas.some((l, k) => !l.impossibilitado && (b.colunas[j].valores[k] ?? 0) !== 0) &&
    b.linhas.every((l, k) => {
      const a = b.colunas[i].valores[k];
      const d = b.colunas[j].valores[k];
      const v = b.colunas[r].valores[k];
      if (l.impossibilitado || l.semOcorrencia) return true;
      if (a === null || d === null || v === null) return false;
      if (d === 0) return v === 0;
      return fatores.some((f) => Math.abs((a / d) * f - v) <= Math.max(0.011, Math.abs(v) * 0.006));
    });
  // ordem de preferência: numerador, denominador e resultado da esquerda para a direita, com o fator da ficha;
  // depois denominador antes do numerador; por último, outros fatores
  const tentativas: [(i: number, j: number, r: number) => boolean, number[]][] = [
    [(i, j, r) => i < j && j < r, [f0]],
    [(i, j, r) => j < i && i < r, [f0]],
    [(i, j, r) => i < j && j < r, [1, 100, 1000]],
    [(i, j, r) => j < i && i < r, [1, 100, 1000]],
  ];
  for (const [ordem, fatores] of tentativas) {
    for (const r of [...cand].reverse()) {
      for (const i of cand) {
        for (const j of cand) {
          if (i === j || i === r || j === r || b.colunas[i].percentual || b.colunas[j].percentual || !ordem(i, j, r)) continue;
          if (confere(i, j, r, fatores)) return { modo: "razao", colNum: i, colDen: j, colRes: r, colValor: null, colPontos: pts };
        }
      }
    }
  }
  // sem conta que feche: usa o resultado (a coluna mais à direita antes da pontuação)
  if (cand.length) {
    const r = cand[cand.length - 1];
    return { ...vazio, modo: "valor", colValor: r, colRes: r, colPontos: pts };
  }
  return { ...vazio, colPontos: pts };
}

/**
 * Liga cada bloco a uma linha do quadro. Primeiro escolhe o indicador (pela semelhança do nome);
 * quando a ficha tem várias metas (ASA 1 a 4, grupos A e B), os blocos dela seguem a ordem do parecer.
 */
export function sugerirAlvos(blocos: Bloco[], linhas: LinhaGrade[]): Record<string, string | null> {
  const porIndicador = new Map<string, LinhaGrade[]>();
  for (const l of linhas) {
    const k = l.item.indicador_id;
    porIndicador.set(k, [...(porIndicador.get(k) ?? []), l]);
  }
  for (const ls of porIndicador.values()) ls.sort((a, b) => (a.componente?.ordem ?? 0) - (b.componente?.ordem ?? 0));

  const pares: { b: Bloco; ind: string; s: number }[] = [];
  for (const b of blocos) {
    if (b.quadro?.startsWith("T")) continue; // tabelas de apontamento de desconto repetem os quadros
    for (const [ind, ls] of porIndicador) {
      const l = ls[0];
      // Quadro 01 é produção valorada; os demais, não
      if (b.quadro === "1" && l.tipo !== "producao") continue;
      if (b.quadro !== "1" && b.quadro !== null && l.tipo === "producao") continue;
      const s = Math.max(...ls.map((x) => Math.max(semelhanca(b.titulo, x.nome), semelhanca(b.titulo, x.versao.nome))));
      if (s >= 0.34) pares.push({ b, ind, s });
    }
  }
  pares.sort((a, b) => b.s - a.s);
  const escolhido = new Map<string, string>();
  const vagas = new Map([...porIndicador].map(([k, ls]) => [k, ls.length]));
  for (const p of pares) {
    if (escolhido.has(p.b.id) || (vagas.get(p.ind) ?? 0) <= 0) continue;
    escolhido.set(p.b.id, p.ind);
    vagas.set(p.ind, vagas.get(p.ind)! - 1);
  }
  const out: Record<string, string | null> = Object.fromEntries(blocos.map((b) => [b.id, null]));
  for (const [ind, ls] of porIndicador) {
    const meus = blocos.filter((b) => escolhido.get(b.id) === ind); // já em ordem de leitura
    meus.forEach((b, k) => (out[b.id] = ls[k]?.chave ?? null));
  }
  return out;
}

export interface Proposta {
  competencia: string;
  situacao: Situacao;
  motivo: Motivo | null;
  numerador: number | null;
  denominador: number | null;
  valor: number | null;
  /** valor que o sistema calcula, para comparar com o do PDF */
  calculado: number | null;
  pontos: number | null;
  resPdf: number | null;
  pontosPdf: number | null;
  alerta: string | null;
}

/** Transforma as linhas do bloco em lançamentos, conforme a leitura escolhida. */
export function propostas(b: Bloco, l: LinhaGrade, leitura: Leitura, motivoPadrao: Motivo | null): Proposta[] {
  const col = (i: number | null, k: number) => (i === null ? null : b.colunas[i]?.valores[k] ?? null);
  return b.linhas.map((ln, k) => {
    const base: Proposta = {
      competencia: ln.competencia, situacao: "apurado", motivo: null, numerador: null, denominador: null, valor: null,
      calculado: null, pontos: null, resPdf: col(leitura.colRes, k), pontosPdf: col(leitura.colPontos, k), alerta: null,
    };
    if (leitura.modo === "ignorar") return { ...base, alerta: "não importado" };
    if (ln.impossibilitado) return { ...base, situacao: "impossibilitado", motivo: motivoPadrao, pontos: 0, alerta: motivoPadrao ? null : "escolha o motivo" };
    if (ln.semOcorrencia) return { ...base, alerta: "sem ocorrências no mês: lance à mão conforme a ficha" };
    let p = { ...base };
    if (leitura.modo === "envio") {
      if (ln.enviado === null) return { ...base, alerta: "não achei “enviado / não enviado”" };
      p.valor = ln.enviado ? 1 : 0;
    } else if (leitura.modo === "valor") {
      p.valor = col(leitura.colValor, k);
      if (p.valor === null) return { ...base, alerta: "célula vazia" };
    } else {
      p.numerador = col(leitura.colNum, k);
      p.denominador = col(leitura.colDen, k);
      if (p.numerador === null || p.denominador === null) return { ...base, alerta: "numerador ou denominador vazio" };
    }
    p.calculado = p.numerador !== null ? calcularValor(p.numerador, p.denominador, l.versao.unidade_medida) : p.valor;
    if (l.componente) {
      const r = pontosLancamento(l.componente, { numerador: p.numerador, denominador: p.denominador, valor: p.valor, situacao: "apurado", motivo: null, condicao_zera: false, justificativa: null }, l.versao.unidade_medida);
      p.pontos = r.pontos;
    }
    const avisos: string[] = [];
    if (p.resPdf !== null && p.calculado !== null && leitura.modo === "razao" && Math.abs(p.resPdf - p.calculado) > Math.max(0.011, Math.abs(p.resPdf) * 0.006)) {
      avisos.push(`resultado no PDF ${p.resPdf.toLocaleString("pt-BR")} × sistema ${p.calculado.toLocaleString("pt-BR")}`);
    }
    if (p.pontosPdf !== null && p.pontos !== null && l.categoria === "igq" && p.pontosPdf !== p.pontos) {
      avisos.push(`pontos no PDF ${p.pontosPdf} × ficha ${p.pontos}`);
    }
    p = { ...p, alerta: avisos.join(" · ") || null };
    return p;
  });
}
