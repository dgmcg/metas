// Monta o anexo técnico (quadro + fichas) como um documento HTML que o Word abre.
import { POLARIDADES, linhasRegra, numeroBr, somaPontos, textoFaixa, type Componente, type Faixa, type Grupo, type Indicador, type Versao } from "./fichas";

export interface ItemAnexo {
  indicador: Indicador;
  versao: Versao;
  comps: Componente[];
}

const esc = (s: string | null | undefined) =>
  (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Texto da ficha → HTML (tópicos "- " viram lista). */
function textoHtml(s: string | null | undefined): string {
  const linhas = (s ?? "").split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!linhas.length) return "—";
  let html = "";
  let lista = false;
  for (const l of linhas) {
    if (/^-\s+/.test(l)) {
      if (!lista) { html += "<ul>"; lista = true; }
      html += `<li>${esc(l.replace(/^-\s+/, ""))}</li>`;
    } else {
      if (lista) { html += "</ul>"; lista = false; }
      html += `<p>${esc(l)}</p>`;
    }
  }
  if (lista) html += "</ul>";
  return html;
}

export interface OpcoesAnexo {
  titulo: string;
  subtitulo: string;
  incluirQuadro: boolean;
  incluirFichas: boolean;
  minuta: boolean;
  /** Pontuação do IGQ → % do valor global (quando o anexo é de um contrato). */
  tabelaIgq?: Faixa[];
  /** Metas de produção do contrato. */
  producao?: { nome: string; meta_mensal: number | null; faixas: Faixa[] }[];
  /** Modelo anterior: % de desconto por indicador (substitui a coluna de pontos). */
  descontos?: Record<string, number | null>;
}

export function montarAnexo(itens: ItemAnexo[], grupos: Grupo[], op: OpcoesAnexo): string {
  const porGrupo = [...grupos, null]
    .map((g) => ({ g, itens: itens.filter((i) => (g ? i.indicador.grupo_id === g.id : !i.indicador.grupo_id)) }))
    .filter((b) => b.itens.length);
  const qualidade = itens.filter((i) => i.indicador.categoria !== "quantitativo");
  const porGrupoQ = porGrupo.map((g) => ({ g: g.g, itens: g.itens.filter((i) => i.indicador.categoria !== "quantitativo") })).filter((g) => g.itens.length);
  const total = qualidade.reduce((s, i) => s + somaPontos(i.comps), 0);

  let quadro = "";
  if (op.incluirQuadro) {
    quadro += `<h2>Quadro de indicadores</h2><table class="quadro" border="1" cellspacing="0" cellpadding="4" width="100%">
      <colgroup><col width="11%"><col width="17%"><col width="17%"><col width="25%"><col width="14%"><col width="8%"><col width="8%"></colgroup><thead><tr>
      <th>Grupo</th><th>Indicador</th><th>Especificação</th><th>Meta</th><th>Fonte de verificação</th>
      ${op.descontos ? `<th colspan="2">Desconto se não cumprida (% do repasse mensal)</th>` : `<th>Pontuação por indicador</th><th>Pontuação por grupo</th>`}</tr></thead><tbody>`;
    for (const b of porGrupoQ) {
      const ptsGrupo = b.itens.reduce((s, i) => s + somaPontos(i.comps), 0);
      b.itens.forEach((i, idx) => {
        const metas = i.comps.length
          ? i.comps.map((c) => `${c.rotulo ? `<strong>${esc(c.rotulo)}</strong><br>` : ""}${esc(c.meta_texto)}<br><span class="regra">${linhasRegra(c, i.versao.unidade_medida).map(esc).join("<br>")}</span>`).join("<hr>")
          : "—";
        quadro += `<tr>
          ${idx === 0 ? `<td rowspan="${b.itens.length}" class="grupo">${esc(b.g?.nome ?? "Sem grupo")}</td>` : ""}
          <td>${esc(i.versao.nome)}</td>
          <td>${esc(i.versao.objetivo)}</td>
          <td>${metas}</td>
          <td>${esc(i.versao.fonte_verificacao)}</td>
          ${op.descontos
            ? `<td class="num" colspan="2">${numeroBr(op.descontos[i.indicador.id] ?? null)}%</td>`
            : `<td class="num">${numeroBr(somaPontos(i.comps))}</td>${idx === 0 ? `<td rowspan="${b.itens.length}" class="num">${numeroBr(ptsGrupo)}</td>` : ""}`}
        </tr>`;
      });
    }
    if (!op.descontos) quadro += `<tr class="total"><td colspan="5">TOTAL</td><td class="num" colspan="2">${numeroBr(total)}</td></tr>`;
    quadro += `</tbody></table>`;
  }
  if (op.tabelaIgq && op.tabelaIgq.length) {
    quadro += `<h2>Pontuação do Índice Global de Qualidade e valor a pagar</h2><table class="quadro" border="1" cellspacing="0" cellpadding="4" width="60%">
      <thead><tr><th>Pontuação do IGQ</th><th>Valor a pagar</th></tr></thead><tbody>${[...op.tabelaIgq]
        .sort((a, b) => (b.pontos ?? 0) - (a.pontos ?? 0))
        .map((f) => `<tr><td>${esc(textoFaixa(f))}</td><td>${numeroBr(f.pontos)}% do valor global do contrato</td></tr>`)
        .join("")}</tbody></table>`;
  }
  if (op.producao && op.producao.length) {
    quadro += `<h2>Metas de produção</h2><table class="quadro" border="1" cellspacing="0" cellpadding="4" width="100%">
      <thead><tr><th>Linha de produção</th><th>Meta mensal</th><th>Volume alcançado no trimestre</th><th>Valor a pagar</th></tr></thead><tbody>`;
    for (const p of op.producao) {
      const fs = [...p.faixas].sort((a, b) => (b.pontos ?? 0) - (a.pontos ?? 0) || (b.de ?? -1) - (a.de ?? -1));
      fs.forEach((f, k) => {
        quadro += `<tr>${k === 0 ? `<td rowspan="${fs.length}">${esc(p.nome)}</td><td rowspan="${fs.length}" class="num">${numeroBr(p.meta_mensal)}</td>` : ""}
          <td>${esc(textoFaixa(f))}% do volume contratado</td><td>${numeroBr(f.pontos)}% do valor global do contrato</td></tr>`;
      });
    }
    quadro += `</tbody></table>`;
  }

  let fichas = "";
  if (op.incluirFichas) {
    fichas += `<h2>Fichas técnicas dos indicadores</h2>`;
    let n = 0;
    for (const b of porGrupo) {
      fichas += `<h3 class="grupo-titulo">${esc((b.g?.nome ?? "Sem grupo").toUpperCase())}</h3>`;
      for (const i of b.itens) {
        n++;
        const v = i.versao;
        const metas = i.comps.length
          ? i.comps.map((c) => `${c.rotulo ? `<strong>${esc(c.rotulo)}:</strong> ` : ""}${esc(c.meta_texto)}`).join("<br>")
          : "—";
        const linhas: [string, string][] = [
          ["Nome", esc(v.nome)],
          ["Conceituação", textoHtml(v.conceituacao)],
          ["Importância", textoHtml(v.importancia)],
          ["Meta", metas],
          ["Método de cálculo", textoHtml(v.metodo_calculo)],
          ["Numerador", textoHtml(v.numerador)],
          ["Denominador", textoHtml(v.denominador)],
          ["Unidade de medida", esc(v.unidade_medida)],
          ["Polaridade", esc(v.polaridade ? POLARIDADES[v.polaridade] : "")],
          ["Periodicidade", esc(v.periodicidade)],
          ["Fonte dos dados", textoHtml(v.fonte_dados)],
          ["Fonte de verificação", textoHtml(v.fonte_verificacao)],
          ["Observações", textoHtml(v.observacoes)],
          ["Referência da meta", textoHtml(v.referencia_meta)],
          ["Referências", textoHtml(v.referencias)],
        ];
        fichas += `<h4>${n}. ${esc(v.nome.toUpperCase())}</h4><table class="ficha" border="1" cellspacing="0" cellpadding="5" width="100%"><colgroup><col width="22%"><col width="78%"></colgroup><tbody>${linhas
          .filter(([r, h]) => h !== "—" || ["Nome", "Meta", "Método de cálculo"].includes(r))
          .map(([r, h]) => `<tr><th>${r}</th><td>${h}</td></tr>`)
          .join("")}</tbody></table>`;
        fichas += `<p class="rodape-ficha">${esc(i.indicador.codigo)} · versão ${v.versao}${v.aprovado_em ? ` · aprovada em ${new Date(v.aprovado_em).toLocaleDateString("pt-BR")}` : " · NÃO APROVADA"}</p>`;
      }
    }
  }

  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(op.titulo)}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #000; margin: 24px; }
  h1 { font-size: 14pt; text-align: center; margin: 0 0 4px; }
  .sub { text-align: center; margin: 0 0 16px; }
  h2 { font-size: 12pt; margin: 22px 0 8px; }
  h3.grupo-titulo { font-size: 11pt; text-align: center; margin: 18px 0 8px; }
  h4 { font-size: 10.5pt; margin: 14px 0 6px; }
  table { border-collapse: collapse; width: 100%; margin-bottom: 6px; }
  th, td { border: 1px solid #000; padding: 4px 6px; vertical-align: top; text-align: left; }
  table.quadro th { background: #d9e2e6; font-size: 9pt; }
  table.quadro td { font-size: 9pt; }
  table.ficha th { width: 22%; background: #eef2f4; font-weight: bold; }
  td.num { text-align: center; }
  td.grupo { font-weight: bold; }
  tr.total td { font-weight: bold; }
  .regra { font-size: 8.5pt; }
  hr { border: 0; border-top: 1px dotted #000; margin: 4px 0; }
  p { margin: 0 0 4px; }
  ul { margin: 0 0 4px 18px; padding: 0; }
  .rodape-ficha { font-size: 8pt; color: #555; text-align: right; }
  .minuta { color: #b00; font-weight: bold; text-align: center; border: 2px solid #b00; padding: 6px; margin-bottom: 12px; }
  @page Paisagem { size: 841.9pt 595.3pt; mso-page-orientation: landscape; margin: 1.5cm; }
  div.Paisagem { page: Paisagem; }
  @page { size: A4 landscape; margin: 1.5cm; }
  @media print { body { margin: 0; } h4 { page-break-after: avoid; } table.ficha { page-break-inside: auto; } }
</style></head><body><div class="Paisagem">
${op.minuta ? `<p class="minuta">MINUTA · contém fichas ainda não aprovadas</p>` : ""}
<h1>${esc(op.titulo)}</h1>
${op.subtitulo ? `<p class="sub">${esc(op.subtitulo)}</p>` : ""}
${quadro}
${fichas}
</div></body></html>`;
}

/** Baixa o documento: .doc (Word abre o HTML) ou .html. */
export function baixar(html: string, nome: string, formato: "doc" | "html") {
  const tipo = formato === "doc" ? "application/msword" : "text/html";
  const blob = new Blob(["\ufeff", html], { type: `${tipo};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${nome}.${formato}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
