// Acervo contratual (Fase 3): tipos, rótulos e leitura do texto dos documentos.
// Funções puras, testadas em acervo.test.ts; a leitura do PDF em si fica em pdf.ts.

export type TipoInstrumento = "contrato" | "termo_aditivo" | "rerratificacao" | "apostilamento" | "outro";
export type StatusQuadro = "rascunho" | "contratual" | "substituido";
export type Regime = "igq" | "por_indicador";

export const TIPOS_INSTRUMENTO: Record<TipoInstrumento, string> = {
  contrato: "Contrato de gestão",
  termo_aditivo: "Termo aditivo",
  rerratificacao: "Rerratificação",
  apostilamento: "Apostilamento",
  outro: "Outro documento",
};

export const STATUS_QUADRO: Record<StatusQuadro, { rotulo: string; selo: "ok" | "alerta" | "neutro" | "info" }> = {
  rascunho: { rotulo: "Rascunho", selo: "neutro" },
  contratual: { rotulo: "Contratual (vigente)", selo: "ok" },
  substituido: { rotulo: "Substituído", selo: "info" },
};

export const REGIMES: Record<Regime, string> = {
  igq: "IGQ (pontos → % a pagar)",
  por_indicador: "Modelo anterior (desconto por indicador)",
};

export interface Instrumento {
  id: string;
  contrato_id: string;
  tipo: TipoInstrumento;
  numero: string;
  data_assinatura: string | null;
  data_publicacao: string | null;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
  valor: number | null;
  objeto: string;
  processo_sei: string | null;
  documento_sei: string | null;
  link_documento: string | null;
  altera_metas: boolean;
  arquivo_nome: string | null;
  arquivo_hash: string | null;
  arquivo_paginas: number | null;
  texto?: string | null;
  criado_por: string | null;
  criado_em: string;
  atualizado_por: string | null;
  atualizado_em: string;
}

/** "11º Termo aditivo", "Contrato de gestão", "1ª Rerratificação" */
export function nomeInstrumento(i: Pick<Instrumento, "tipo" | "numero">): string {
  const base = TIPOS_INSTRUMENTO[i.tipo];
  return i.numero.trim() ? `${i.numero.trim()} ${base.charAt(0).toLowerCase()}${base.slice(1)}` : base;
}

/** Ordena para a linha do tempo: início de vigência, depois assinatura, depois cadastro. */
export function ordemCronologica(a: Instrumento, b: Instrumento): number {
  const da = a.vigencia_inicio ?? a.data_assinatura ?? a.criado_em.slice(0, 10);
  const db = b.vigencia_inicio ?? b.data_assinatura ?? b.criado_em.slice(0, 10);
  return da.localeCompare(db) || a.criado_em.localeCompare(b.criado_em);
}

// ---------------------------------------------------------------------
// Texto extraído do PDF
// ---------------------------------------------------------------------

export const MARCA_PAGINA = /^\[\[página (\d+)\]\]$/;

/** Linhas que o SEI imprime em toda página (endereço e data/hora da impressão). */
const RODAPE_SEI = [
  /^https?:\/\/sei\.[^\s]+/i,
  /^\d{2}\/\d{2}\/\d{4},?\s+\d{2}:\d{2}\s+SEI\//i,
  /^SEI\s+\d[\d.]*\s*\/\s*pg\.\s*\d+/i,
];

/**
 * Limpa o texto das páginas: tira cabeçalhos e rodapés repetidos (os do SEI e
 * qualquer linha que se repita em boa parte das páginas), junta espaços e marca
 * o início de cada página com [[página N]].
 */
export function limparPaginas(paginas: string[]): string {
  const normal = (l: string) => l.replace(/\s+/g, " ").trim();
  const porPagina = paginas.map((p) => p.split("\n").map(normal).filter(Boolean));
  const contagem = new Map<string, number>();
  for (const linhas of porPagina) {
    for (const l of new Set(linhas.map((x) => x.replace(/\d+/g, "#")))) contagem.set(l, (contagem.get(l) ?? 0) + 1);
  }
  const limite = Math.max(3, Math.ceil(porPagina.length * 0.4));
  const repetida = (l: string) => porPagina.length >= 3 && (contagem.get(l.replace(/\d+/g, "#")) ?? 0) >= limite && l.length < 160;
  const saida: string[] = [];
  porPagina.forEach((linhas, i) => {
    saida.push(`[[página ${i + 1}]]`);
    const inicio = saida.length;
    for (const l of linhas) {
      if (RODAPE_SEI.some((r) => r.test(l))) continue;
      if (repetida(l)) continue;
      const ant = saida.length > inicio ? saida[saida.length - 1] : null;
      // linha que continua a frase anterior (começa com minúscula) volta para o mesmo parágrafo
      if (ant && /^[a-zà-ú(]/.test(l) && !/[.:;!?]$/.test(ant)) saida[saida.length - 1] = `${ant} ${l}`;
      else saida.push(l);
    }
  });
  return saida.join("\n");
}

const TITULO = /^(CL[ÁA]USULA\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ]+(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ]+)?|ANEXO(?:\s+T[ÉE]CNICO)?\s+[IVXLC\d]+|AP[ÊE]NDICE\s+[IVXLC\d]+)\b/;

export interface ItemSumario {
  linha: number;
  titulo: string;
  pagina: number;
}

/** Sumário: cláusulas, anexos e apêndices, com a página em que aparecem. */
export function sumario(texto: string): ItemSumario[] {
  const out: ItemSumario[] = [];
  let pagina = 1;
  const vistos = new Set<string>();
  texto.split("\n").forEach((l, i) => {
    const m = MARCA_PAGINA.exec(l);
    if (m) {
      pagina = Number(m[1]);
      return;
    }
    const t = l.trim();
    if (t.length > 140 || !TITULO.test(t)) return;
    // referência no meio do texto ("conforme Anexo III deste termo") não é título
    if (!/^(CL[ÁA]USULA|ANEXO|AP[ÊE]NDICE)/.test(t) || /[a-z]{4,}/.test(t.split(/[–—-]/)[0])) return;
    const chave = t.toUpperCase().replace(/\s+/g, " ");
    if (vistos.has(chave)) return;
    vistos.add(chave);
    out.push({ linha: i, titulo: t, pagina });
  });
  return out;
}

export interface Sugestao {
  tipo?: TipoInstrumento;
  numero?: string;
  contrato?: string;
  documento_sei?: string;
  processo_sei?: string;
  vigencia_inicio?: string;
  objeto?: string;
}

const isoDeBr = (s: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : undefined;
};

/** Lê o começo do documento e sugere tipo, número, processo, vigência e objeto. */
export function sugerirDados(texto: string): Sugestao {
  const ini = texto.slice(0, 12000).replace(/\[\[página \d+\]\]\n?/g, "");
  const plano = ini.replace(/\s+/g, " ");
  const s: Sugestao = {};
  const ta = /(\d{1,3})\s*[ºo°ª]\s*TERMO\s+ADITIVO/i.exec(plano);
  if (/TERMO\s+DE\s+APOSTILAMENTO|APOSTILAMENTO/i.test(plano.slice(0, 600))) s.tipo = "apostilamento";
  else if (/RERRATIFICA/i.test(plano.slice(0, 600))) s.tipo = "rerratificacao";
  else if (ta) {
    s.tipo = "termo_aditivo";
    s.numero = `${ta[1]}º`;
  } else if (/CONTRATO\s+DE\s+GEST[ÃA]O/i.test(plano.slice(0, 600))) s.tipo = "contrato";
  const cg = /CONTRATO\s+DE\s+GEST[ÃA]O\s+N[º°o.]*\s*(\d{1,4}\/\d{4})/i.exec(plano);
  if (cg) s.contrato = cg[1];
  const sei = /SEI\/GOVPE\s*-\s*(\d{6,})/i.exec(texto);
  if (sei) s.documento_sei = sei[1];
  const proc = /\b(\d{10}\.\d{6}\/\d{4}-\d{2})\b/.exec(plano);
  if (proc) s.processo_sei = proc[1];
  const vig = /termo\s+inicial\s+em\s+(\d{2}\/\d{2}\/\d{4})|vig[êe]ncia\s+(?:a\s+partir\s+de|em)\s+(\d{2}\/\d{2}\/\d{4})|vig[êe]ncia\s+de\s+(\d{2}\/\d{2}\/\d{4})/i.exec(plano);
  if (vig) s.vigencia_inicio = isoDeBr(vig[1] ?? vig[2] ?? vig[3]);
  const obj = /Constitui\s+objeto\s+d[oa]\s+presente\s+[^,]*?\s+(?:a|o)\s+(.+?)(?:\.\s|;\s)/i.exec(plano);
  if (obj) {
    const t = obj[1].trim().replace(/\s+([,.;:])/g, "$1");
    s.objeto = t.charAt(0).toUpperCase() + t.slice(1) + ".";
  }
  return s;
}

/** Procura um termo no texto e devolve os números das linhas que o contêm. */
export function linhasComTermo(texto: string, termo: string): number[] {
  const t = normalizar(termo);
  if (t.length < 2) return [];
  const out: number[] = [];
  texto.split("\n").forEach((l, i) => {
    if (!MARCA_PAGINA.test(l) && normalizar(l).includes(t)) out.push(i);
  });
  return out;
}

/** Sem acentos e em minúsculas, para buscar "VIGENCIA" e achar "vigência". */
export function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** SHA-256 de um arquivo, em hexadecimal (a "impressão digital" do PDF). */
export async function hashArquivo(dados: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", dados);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
