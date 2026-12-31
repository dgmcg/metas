// Monta o Parecer Técnico CTAI trimestral (estrutura das seções 1 a 10) como documento
// HTML que o Word abre. Os quadros vêm dos lançamentos; os textos livres, da CTAI.
import { nomeMes } from "./apuracao";

const esc = (s: string | null | undefined) =>
  (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Texto livre → parágrafos (linhas em branco separam parágrafos; "- " vira tópico). */
function paragrafos(s: string | null | undefined): string {
  const blocos = (s ?? "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return blocos
    .map((b) =>
      b.split("\n").every((l) => /^-\s+/.test(l.trim()))
        ? `<ul>${b.split("\n").map((l) => `<li>${esc(l.trim().replace(/^-\s+/, ""))}</li>`).join("")}</ul>`
        : `<p>${esc(b).replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
}

const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
const num = (n: number | null | undefined, casas = 2) =>
  n === null || n === undefined ? "—" : n.toLocaleString("pt-BR", { maximumFractionDigits: casas });

export interface TextosParecer {
  identificacao?: string;
  analise_producao?: string;
  analise_acompanhamento?: string;
  analise_qualidade?: string;
  financeiro?: string;
  cma?: string;
  consideracoes?: string;
  membros?: string;
}

export interface LinhaProducao {
  numero: string;
  nome: string;
  especificacao: string;
  fonte: string;
  metas: (number | null)[];
  valores: (string | null)[];
  percentual: number | null;
  status: string;
}

export interface LinhaAcompanhamento {
  numero: string;
  nome: string;
  especificacao: string;
  meta: string;
  fonte: string;
  meses: string[];
}

export interface LinhaQualidade {
  numero: string;
  nome: string;
  meta: string;
  fonte: string;
  meses: { numerador: number | null; denominador: number | null; valor: string; pontosMax: number | null; pontos: number | null; status: string; desconto?: string }[];
}

export interface DadosParecer {
  numeroParecer: string;
  unidade: string;
  oss: string;
  contrato: string;
  ano: number;
  trimestre: number;
  meses: string[];
  regime: "igq" | "por_indicador";
  producao: LinhaProducao[];
  acompanhamento: LinhaAcompanhamento[];
  qualidade: LinhaQualidade[];
  igq: { mes: string; pontos: number | null; pago: number | null }[];
  maximoIgq: number;
  apontamentos: string[];
  textos: TextosParecer;
  retificacao?: { justificativa: string; mudancas: { onde: string; leia: string; item: string }[] };
  minuta: boolean;
}

const periodo = (d: DadosParecer) => `${nomeMes(d.meses[0])} a ${nomeMes(d.meses[2])}`;

export function montarParecer(d: DadosParecer): string {
  const tri = `${d.trimestre}º trimestre de ${d.ano}`;
  const cab = (titulo: string) => `<h2>${titulo}</h2>`;
  const mesesNomes = d.meses.map((m) => nomeMes(m, true));
  let q = 0;
  const quadro = (titulo: string) => `<p class="quadro-titulo">Quadro ${String(++q).padStart(2, "0")} - ${titulo} - ${tri}</p>`;
  const fonte = (f: string) => `<p class="fonte">Fonte: ${esc(f)} - ${esc(d.unidade)} - ${periodo(d)} (${tri}).</p>`;

  let s5 = cab("5. DA ANÁLISE DOS INDICADORES ASSISTENCIAIS CONTRATUAIS");
  s5 += `<p>A verificação do cumprimento das metas contratuais é mensal; a consolidação e a análise dos indicadores são trimestrais. Quando houver descumprimento, o desconto ocorrerá nos meses subsequentes ao trimestre em que se realizou a consolidação das informações.</p>`;

  if (d.producao.length) {
    s5 += `<h3>5.1. Dos Indicadores de Produção Valorados - Parte variável</h3>`;
    s5 += `<p>Após análise do Sistema de Monitoramento de Metas Assistenciais (SIMAS), obtiveram-se os seguintes resultados, conforme Quadro ${String(q + 1).padStart(2, "0")}:</p>`;
    s5 += quadro("Resultados Alcançados");
    s5 += `<table border="1" cellspacing="0" cellpadding="4" width="100%"><thead><tr><th>N.º</th><th>Período</th><th>Indicador</th><th>Especificação</th><th>Meta Mensal</th><th>Fonte de Verificação</th><th>Produção Alcançada</th><th>% Trimestral</th><th>Status</th></tr></thead><tbody>`;
    for (const l of d.producao) {
      mesesNomes.forEach((m, k) => {
        s5 += `<tr>${k === 0 ? `<td rowspan="3">${esc(l.numero)}</td>` : ""}<td>${m}</td>${k === 0 ? `<td rowspan="3">${esc(l.nome)}</td><td rowspan="3">${esc(l.especificacao)}</td>` : ""}<td class="num">${num(l.metas[k], 0)}</td>${k === 0 ? `<td rowspan="3">${esc(l.fonte)}</td>` : ""}<td class="num">${esc(l.valores[k] ?? "—")}</td>${k === 0 ? `<td rowspan="3" class="num">${pct(l.percentual)}</td><td rowspan="3">${esc(l.status)}</td>` : ""}</tr>`;
      });
    }
    s5 += `</tbody></table>` + fonte("SIMAS");
    s5 += paragrafos(d.textos.analise_producao);
  }

  if (d.acompanhamento.length) {
    s5 += `<h3>5.2. Dos Indicadores de Produção (Sem Valoração Financeira)</h3>`;
    s5 += `<p>Após análise dos Relatórios assistenciais mensais e SIMAS da Unidade, obtiveram-se os seguintes resultados, conforme Quadro ${String(q + 1).padStart(2, "0")}:</p>`;
    s5 += quadro("Resultados Alcançados");
    s5 += `<table border="1" cellspacing="0" cellpadding="4" width="100%"><thead><tr><th>N.º</th><th>Período</th><th>Indicador</th><th>Especificação</th><th>Meta Mensal</th><th>Fonte de Verificação</th><th>Status</th></tr></thead><tbody>`;
    for (const l of d.acompanhamento) {
      mesesNomes.forEach((m, k) => {
        s5 += `<tr>${k === 0 ? `<td rowspan="3">${esc(l.numero)}</td>` : ""}<td>${m}</td>${k === 0 ? `<td rowspan="3">${esc(l.nome)}</td><td rowspan="3">${esc(l.especificacao)}</td><td rowspan="3">${esc(l.meta)}</td><td rowspan="3">${esc(l.fonte)}</td>` : ""}<td>${esc(l.meses[k])}</td></tr>`;
      });
    }
    s5 += `</tbody></table>` + fonte("Relatórios assistenciais mensais / SIMAS");
    s5 += paragrafos(d.textos.analise_acompanhamento);
  }

  if (d.qualidade.length) {
    const igq = d.regime === "igq";
    s5 += `<h3>5.3. Dos Indicadores de Qualidade ${igq ? "Valorados - Índice Global de Qualidade" : ""}</h3>`;
    s5 += `<p>Após análise dos Relatórios assistenciais mensais e SIMAS da Unidade, obtiveram-se os seguintes resultados, conforme Quadro ${String(q + 1).padStart(2, "0")}:</p>`;
    s5 += quadro("Resultados Alcançados");
    s5 += `<table border="1" cellspacing="0" cellpadding="4" width="100%"><thead><tr><th>N.º</th><th>Período</th><th>Indicador</th><th>Meta</th><th>Fonte de Verificação</th><th>Numerador</th><th>Denominador</th><th>Resultado</th>${igq ? "<th>Pontuação Máxima</th><th>Pontuação Atingida</th>" : "<th>Status</th><th>Desconto</th>"}</tr></thead><tbody>`;
    for (const l of d.qualidade) {
      mesesNomes.forEach((m, k) => {
        const x = l.meses[k];
        s5 += `<tr>${k === 0 ? `<td rowspan="3">${esc(l.numero)}</td>` : ""}<td>${m}</td>${k === 0 ? `<td rowspan="3">${esc(l.nome)}</td><td rowspan="3">${esc(l.meta)}</td><td rowspan="3">${esc(l.fonte)}</td>` : ""}<td class="num">${num(x?.numerador)}</td><td class="num">${num(x?.denominador)}</td><td class="num">${esc(x?.valor ?? "—")}</td>${igq ? `<td class="num">${num(x?.pontosMax)}</td><td class="num">${num(x?.pontos)}</td>` : `<td>${esc(x?.status ?? "—")}</td><td class="num">${esc(x?.desconto ?? "—")}</td>`}</tr>`;
      });
    }
    if (igq) {
      s5 += `<tr class="total"><td colspan="8">ÍNDICE GLOBAL DE QUALIDADE</td><td colspan="2">${d.igq.map((g) => `${nomeMes(g.mes, true)}: ${num(g.pontos)}`).join(" · ")}</td></tr>`;
    }
    s5 += `</tbody></table>` + fonte("Relatórios assistenciais mensais / SIMAS");
    s5 += paragrafos(d.textos.analise_qualidade);
    if (igq) {
      s5 += `<p>Assim sendo, a Unidade atingiu as seguintes pontuações do Índice Global de Qualidade: ${d.igq.map((g) => `${nomeMes(g.mes)} (${num(g.pontos)})`).join(", ").replace(/, ([^,]*)$/, " e $1")}.</p>`;
    }
  }

  const corpo = `
${d.minuta ? `<p class="minuta">MINUTA · trimestre ainda não validado no sistema</p>` : ""}
${d.retificacao ? `<p class="minuta">RETIFICAÇÃO</p>` : ""}
<h1>PARECER TÉCNICO CTAI N.º ${esc(d.numeroParecer || "____/____")}</h1>
<p class="centro"><strong>${esc(d.unidade.toUpperCase())} – ${tri.toUpperCase()}</strong></p>
<p><strong>Objeto:</strong> Análise técnica trimestral dos relatórios assistenciais mensais apresentados pela unidade ${esc(d.unidade)}, sobre os resultados da execução das metas contratuais, referente ao ${tri} (${periodo(d)}), no âmbito do Contrato de Gestão n.º ${esc(d.contrato)}, celebrado entre a Secretaria Estadual de Saúde de Pernambuco (SES/PE) e a Organização Social de Saúde (OSS) ${esc(d.oss)}.</p>
${d.retificacao ? `<h2>DA RETIFICAÇÃO</h2><p>${esc(d.retificacao.justificativa)}</p><table border="1" cellspacing="0" cellpadding="4" width="100%"><thead><tr><th>Item</th><th>Onde se lê</th><th>Leia-se</th></tr></thead><tbody>${d.retificacao.mudancas.map((m) => `<tr><td>${esc(m.item)}</td><td>${esc(m.onde)}</td><td>${esc(m.leia)}</td></tr>`).join("") || `<tr><td colspan="3">Sem alteração nos resultados lançados.</td></tr>`}</tbody></table>` : ""}
${cab("1. DA INTRODUÇÃO")}
<p>Chegam a esta Comissão Técnica de Acompanhamento Interno dos Contratos de Gestão - CTAI os relatórios assistenciais mensais referentes às competências de ${periodo(d)} de ${d.ano} (${d.trimestre}º trimestre), para fins de análise técnica dos resultados apresentados na execução do Contrato de Gestão n.º ${esc(d.contrato)}, celebrado entre a Secretaria Estadual de Saúde de Pernambuco (SES/PE) e a Organização Social de Saúde (OSS) ${esc(d.oss)}, para gerenciamento, operacionalização e execução das ações e serviços de saúde na unidade ${esc(d.unidade)}.</p>
<p>É o que se tinha para relatar.</p>
${cab("2. DA FUNDAMENTAÇÃO LEGAL")}
<p>Para a emissão do presente Parecer Técnico, esta Comissão refere-se ao Artigo 35 do Decreto Estadual n.º 58.200/2025, parágrafo único, inciso III, in verbis:</p>
<blockquote>“(...) Art. 35. As atribuições da Comissão Técnica de Acompanhamento Interno - CTAI, previstas no parágrafo único do art. 15 da Lei nº 15.210, de 2013, serão exercidas da seguinte forma: (...) III - emissão de parecer, contendo a análise técnica trimestral dos relatórios mensais apresentados pela OSS sobre os resultados alcançados na execução do contrato de gestão, incluindo os apontamentos de descontos pelo não atingimento de metas a serem aplicados pelo gestor do contrato;”</blockquote>
<p>É o que dispõe a Lei no caso concreto.</p>
${cab("3. DA IDENTIFICAÇÃO DO CONTRATO DE GESTÃO, DA ORGANIZAÇÃO SOCIAL DE SAÚDE E UNIDADE DE SAÚDE")}
<p><strong>Organização Social de Saúde:</strong> ${esc(d.oss)};<br><strong>Contrato de Gestão n.º:</strong> ${esc(d.contrato)};<br><strong>Unidade:</strong> ${esc(d.unidade)};<br><strong>Período analisado:</strong> ${periodo(d)} de ${d.ano};</p>
${paragrafos(d.textos.identificacao)}
${cab("4. DO SISTEMA DE MONITORAMENTO DE METAS ASSISTENCIAIS - SIMAS")}
<p>Os dados referentes aos indicadores de produção apresentados nos Pareceres Técnicos CTAI emitidos a partir do 1º trimestre de 2024 foram obtidos por meio do Sistema de Monitoramento de Metas Assistenciais (SIMAS), e os referentes aos indicadores de qualidade, a partir do 1º trimestre de 2025, nos termos das Portarias SES/PE n.º 591/2022 e n.º 016/2023 e dos Memorandos CTAI encaminhados às Unidades e respectivas OSS.</p>
<p>É o que se tinha para relatar.</p>
${s5}
${cab("6. DOS APONTAMENTOS DE DESCONTOS")}
<p>O valor a pagar está diretamente relacionado ao cumprimento das metas contratuais valoradas. Caso a Unidade não alcance a meta mínima definida em Contrato, o desconto deverá ocorrer conforme o Anexo Técnico II do Contrato - Sistema de Pagamento, observado o art. 15-A da Lei Estadual n.º 15.210/2013 quanto à compensação dos Indicadores de Produção, excetuados os serviços de urgência e emergência.</p>
${d.apontamentos.map((a) => `<p>${esc(a)}</p>`).join("")}
${cab(`7. DAS INFORMAÇÕES FINANCEIRAS ACERCA DA EXECUÇÃO DO CONTRATO DE GESTÃO N.º ${esc(d.contrato)}`)}
${paragrafos(d.textos.financeiro) || "<p>—</p>"}
${cab("8. DAS CONSIDERAÇÕES SOBRE O PARECER CONCLUSIVO DA COMISSÃO MISTA DE AVALIAÇÃO - CMA")}
${paragrafos(d.textos.cma) || "<p>—</p>"}
${cab("9. DAS CONSIDERAÇÕES FINAIS")}
<p>Após análise dos dados apresentados pela unidade ${esc(d.unidade)}, transcritos nos Quadros deste parecer, esta Comissão Técnica de Acompanhamento Interno dos Contratos de Gestão - CTAI faz as seguintes considerações:</p>
${paragrafos(d.textos.consideracoes) || "<p>Sem considerações adicionais.</p>"}
${cab("10. DA CONCLUSÃO")}
<p>A Comissão Técnica de Acompanhamento Interno dos Contratos de Gestão - CTAI tem primado pelo monitoramento eficaz das metas e serviços pactuados, levando-se em consideração todos os aspectos apresentados nos relatórios enviados pela unidade ${esc(d.unidade)}, gerenciada pela Organização Social de Saúde ${esc(d.oss)}, e sob o prisma dos princípios da eficiência e da legalidade da Administração Pública. Esta Comissão, fundamentada no inciso IV do parágrafo único do artigo 15 da Lei Estadual n.º 15.210/2013, regulamentada pelo Decreto Estadual n.º 58.200/2025, elabora o presente parecer, visando ao acompanhamento, fiscalização e supervisão por esta Secretaria.</p>
<p>Outrossim, visando ao cumprimento do artigo 16 da Lei supracitada, esta Comissão encaminhará o presente Parecer Técnico CTAI à Comissão Mista de Avaliação, para análise e emissão do parecer conclusivo e demais providências.</p>
<p class="centro">Recife, data da assinatura eletrônica.</p>
<p class="centro">${esc(d.textos.membros ?? "").split("\n").filter(Boolean).join("<br>")}</p>
<p class="centro">Comissão Técnica de Acompanhamento Interno dos Contratos de Gestão - CTAI</p>`;

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Parecer Técnico CTAI ${esc(d.numeroParecer)}</title>
<style>
  @page Paisagem { size: 841.9pt 595.3pt; mso-page-orientation: landscape; margin: 1.5cm; }
  div.Paisagem { page: Paisagem; }
  @page { size: A4 landscape; margin: 1.5cm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #000; margin: 24px; }
  h1 { font-size: 13pt; text-align: center; margin: 0 0 4px; }
  h2 { font-size: 11pt; margin: 18px 0 6px; }
  h3 { font-size: 10.5pt; margin: 14px 0 6px; }
  p { margin: 0 0 6px; text-align: justify; }
  .centro { text-align: center; }
  blockquote { margin: 6px 0 6px 40px; font-size: 9.5pt; }
  table { border-collapse: collapse; width: 100%; margin: 4px 0 4px; }
  th, td { border: 1px solid #000; padding: 3px 5px; font-size: 8.5pt; vertical-align: middle; text-align: center; }
  th { background: #d9e2e6; }
  td.num { text-align: right; }
  tr.total td { font-weight: bold; }
  .quadro-titulo { text-align: center; font-weight: bold; font-size: 9.5pt; margin-top: 8px; }
  .fonte { font-size: 8.5pt; }
  .minuta { color: #b00; font-weight: bold; text-align: center; border: 2px solid #b00; padding: 6px; }
  ul { margin: 0 0 6px 20px; }
</style></head><body><div class="Paisagem">${corpo}</div></body></html>`;
}
