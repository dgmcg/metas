// Lê o texto de um PDF no próprio navegador (pdf.js). O arquivo não sai do computador.
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { hashArquivo, limparPaginas, sugerirDados, type Sugestao } from "./acervo";
import type { Pedaco } from "./importacao";

GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfLido {
  nome: string;
  paginas: number;
  hash: string;
  texto: string;
  sugestao: Sugestao;
  /** Páginas sem texto (provavelmente digitalizadas como imagem). */
  paginasSemTexto: number;
}

interface ItemTexto {
  str: string;
  hasEOL?: boolean;
  transform?: number[];
  width?: number;
}

/** Monta as linhas de uma página a partir dos pedaços de texto do pdf.js. */
function linhasDaPagina(itens: ItemTexto[]): string {
  let out = "";
  let yAnterior: number | null = null;
  for (const it of itens) {
    const y = it.transform ? it.transform[5] : null;
    if (yAnterior !== null && y !== null && Math.abs(y - yAnterior) > 4 && !out.endsWith("\n")) out += "\n";
    out += it.str;
    if (it.hasEOL) out += "\n";
    else if (it.str && !/\s$/.test(it.str)) out += " ";
    if (y !== null) yAnterior = y;
  }
  return out;
}

export async function lerPdf(arquivo: File, aoAvancar?: (feitas: number, total: number) => void): Promise<PdfLido> {
  const { pedacos: _p, ...lido } = await lerPdfComPosicoes(arquivo, aoAvancar);
  return lido;
}

/** Igual a lerPdf, mas também devolve a posição de cada pedaço de texto (para ler tabelas). */
export async function lerPdfComPosicoes(arquivo: File, aoAvancar?: (feitas: number, total: number) => void): Promise<PdfLido & { pedacos: Pedaco[] }> {
  const dados = await arquivo.arrayBuffer();
  const hash = await hashArquivo(dados);
  // o pdf.js "consome" o buffer; passa uma cópia
  const doc = await getDocument({ data: new Uint8Array(dados.slice(0)) }).promise;
  const paginas: string[] = [];
  const pedacos: Pedaco[] = [];
  let semTexto = 0;
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n);
    const conteudo = await pagina.getTextContent();
    const texto = linhasDaPagina(conteudo.items as ItemTexto[]);
    const altura = pagina.getViewport({ scale: 1 }).height;
    for (const it of conteudo.items as ItemTexto[]) {
      if (it.str?.trim() && it.transform) pedacos.push({ p: n, x: it.transform[4], y: altura - it.transform[5], w: it.width ?? 0, s: it.str });
    }
    if (!texto.trim()) semTexto++;
    paginas.push(texto);
    aoAvancar?.(n, doc.numPages);
  }
  const total = doc.numPages;
  await doc.destroy();
  const texto = limparPaginas(paginas);
  // o número do documento SEI está no cabeçalho que a limpeza retira: procura no texto bruto
  const sugestao = { ...sugerirDados(texto), documento_sei: sugerirDados(paginas.join("\n")).documento_sei };
  return { nome: arquivo.name, paginas: total, hash, texto, sugestao, paginasSemTexto: semTexto, pedacos };
}
