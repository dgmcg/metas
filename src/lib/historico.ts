// Importação do histórico de descontos da planilha do AppSheet (aba "Desconto", em CSV).
// Uma linha da planilha = unidade + trimestre, com até 8 apontamentos de produção e até
// 33 de qualidade. Cada apontamento vira um apontamento do sistema com as etapas registradas.
import type { Decisao, Origem, StatusDesconto, TipoEvento } from "./descontos";

/** Leitor de CSV (aspas, vírgulas e quebras de linha dentro do campo). */
export function lerCsv(texto: string): string[][] {
  const t = texto.replace(/^\ufeff/, "");
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === ",") {
      linha.push(campo);
      campo = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = "";
    } else campo += c;
  }
  if (campo !== "" || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas.filter((l) => l.some((x) => x.trim() !== ""));
}

/** "654539,91", "R$  1 309 079,81" → número. */
export function valorBr(s: string | undefined): number | null {
  if (!s) return null;
  const t = s.replace(/R\$/g, "").replace(/[\s\u00a0]/g, "").trim();
  if (!t || /^nan$/i.test(t) || t.startsWith("#")) return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : null;
}

/** "22/04/2025" → "2025-04-22" */
export function dataBr(s: string | undefined): string | null {
  const m = (s ?? "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

const verdade = (s: string | undefined) => /^(true|sim|verdadeiro)$/i.test((s ?? "").trim());

export interface ItemHistorico {
  n: number;
  grupo: "producao" | "qualidade";
  nome: string;
  valor: number;
  decisao: "ACATADO" | "NÃO ACATADO" | "";
  julgamento: string;
  compensa: boolean;
  valorPosCompensacao: number | null;
  prazoCompensacao: string | null;
  revisa: string;
}

export interface LinhaHistorico {
  id: string;
  codigo: string;
  tipo: string;
  cg: string;
  ano: number;
  trimestre: number;
  parecerArquivo: string;
  notificacaoOk: boolean;
  sei: string;
  dataNotificacao: string | null;
  prazoDefesa: string | null;
  fezDefesa: boolean | null;
  recurso: "SIM" | "NÃO" | "";
  dataRecurso: string | null;
  deliberacaoRecurso: string;
  envioGafcg: string | null;
  revisaoAta: string;
  itens: ItemHistorico[];
  planilha: { apontado: number; acatado: number; efetivado: number };
}

const chave = (h: string) => h.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s.?]/g, "").toLowerCase();

export function lerPlanilhaDescontos(texto: string): { linhas: LinhaHistorico[]; avisos: string[] } {
  const tab = lerCsv(texto);
  if (!tab.length) return { linhas: [], avisos: ["Arquivo vazio."] };
  const cab = tab[0].map(chave);
  const col = (nome: string) => cab.indexOf(chave(nome));
  const obrig = ["ID_Desconto", "Unidade", "Ano", "Trimestre", "Apontamento 1", "Apontamento 9"];
  const faltam = obrig.filter((o) => col(o) < 0);
  if (faltam.length) return { linhas: [], avisos: [`Esta não parece a aba "Desconto" do AppSheet: faltam as colunas ${faltam.join(", ")}.`] };

  const linhas: LinhaHistorico[] = [];
  const avisos: string[] = [];
  for (const r of tab.slice(1)) {
    const v = (nome: string) => {
      const i = col(nome);
      return i < 0 ? "" : (r[i] ?? "").trim();
    };
    const id = v("ID_Desconto");
    if (!id) continue;
    const tri = Number(v("Trimestre").match(/\d/)?.[0] ?? 0);
    const ano = Number(v("Ano"));
    const itens: ItemHistorico[] = [];
    for (let n = 1; n <= 41; n++) {
      const nome = v(`Apontamento ${n}`);
      const valor = valorBr(v(`Valor ${n}`));
      if (!nome && !valor) continue;
      itens.push({
        n, grupo: n <= 8 ? "producao" : "qualidade", nome: nome || "(sem nome na planilha)", valor: valor ?? 0,
        decisao: (["ACATADO", "NÃO ACATADO"].includes(v(`Decisao${n}`)) ? v(`Decisao${n}`) : "") as ItemHistorico["decisao"],
        julgamento: v(`julgamento${n}`), compensa: verdade(v(`Compensa ${n}`)),
        valorPosCompensacao: valorBr(v(`Valor PC ${n}`)), prazoCompensacao: dataBr(v(`Prazo comp${n}`)), revisa: v(`Revisa${n}`),
      });
    }
    const fez = v("Fez Defesa?");
    linhas.push({
      id, codigo: v("Unidade"), tipo: v("Tipo"), cg: v("C.G"), ano, trimestre: tri,
      parecerArquivo: v("Parecer CTAI").split("/").pop() ?? "",
      notificacaoOk: v("Status da Notificação").toUpperCase() === "OK", sei: v("SEI"),
      dataNotificacao: dataBr(v("Data envio da Notificação")), prazoDefesa: dataBr(v("Prazo para defesa")),
      fezDefesa: fez === "" ? null : verdade(fez),
      recurso: (["SIM", "NÃO"].includes(v("Solicitou Recurso?").toUpperCase()) ? v("Solicitou Recurso?").toUpperCase() : "") as LinhaHistorico["recurso"],
      dataRecurso: dataBr(v("Data do Recurso")), deliberacaoRecurso: v("deliberação recurso"),
      envioGafcg: dataBr(v("Envio a GAFCG")) ?? dataBr(v("Data de envio a GAFCG")), revisaoAta: v("Revisão de Ata"),
      itens,
      planilha: { apontado: valorBr(v("Total Apontado")) ?? 0, acatado: valorBr(v("Total Acatado")) ?? 0, efetivado: valorBr(v("Total Efetivado")) ?? 0 },
    });
    if (!tri || !ano) avisos.push(`${id}: ano ou trimestre ilegível.`);
  }
  return { linhas, avisos };
}

export interface EventoImportado {
  tipo: TipoEvento;
  data?: string | null;
  documento_sei?: string | null;
  decisao?: Decisao | null;
  valor_resultante?: number | null;
  observacao?: string | null;
  status_depois: StatusDesconto;
}

export interface ItemImportado {
  id_externo: string;
  contrato_id: string;
  origem: Origem;
  ano: number;
  trimestre: number;
  descricao: string;
  valor: number;
  valor_final: number;
  status: StatusDesconto;
  memoria: Record<string, unknown>;
  eventos: EventoImportado[];
}

const fmtData = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "sem data na planilha");

/** Monta o apontamento e as etapas a partir do que a planilha registrou. */
export function montarItem(l: LinhaHistorico, it: ItemHistorico, contrato: string): ItemImportado {
  const ev: EventoImportado[] = [];
  let st = "apontado" as StatusDesconto;
  let final = it.valor;
  const add = (e: Omit<EventoImportado, "status_depois">, novo: StatusDesconto) => {
    st = novo;
    ev.push({ ...e, status_depois: novo });
  };
  add({ tipo: "geracao", valor_resultante: it.valor, observacao: `Importado do AppSheet (registro ${l.id}, item ${it.n}).${l.parecerArquivo ? ` Arquivo do parecer: ${l.parecerArquivo}.` : ""}` }, "apontado");

  const notificar = () => {
    if (st !== "apontado") return;
    add({
      tipo: "notificacao", data: l.dataNotificacao, documento_sei: l.sei || null,
      observacao: `${l.sei ? `Processo SEI ${l.sei}. ` : ""}Envio: ${fmtData(l.dataNotificacao)}.${l.prazoDefesa ? ` Prazo de defesa: ${fmtData(l.prazoDefesa)}.` : ""}`,
    }, "notificado");
  };
  if (l.notificacaoOk || l.dataNotificacao) notificar();

  if (it.grupo === "producao" && it.compensa) {
    notificar();
    final = 0;
    add({ tipo: "compensacao", valor_resultante: 0, observacao: `Compensação registrada no AppSheet${it.prazoCompensacao ? ` (prazo até ${fmtData(it.prazoCompensacao)})` : ""}.` }, "compensado");
  } else {
    if (it.decisao || l.fezDefesa) {
      notificar();
      add({ tipo: "defesa", observacao: "Defesa apresentada (registro do AppSheet, sem data)." }, "em_defesa");
    }
    if (it.decisao === "ACATADO") {
      final = 0;
      add({ tipo: "decisao_defesa", decisao: "deferido", valor_resultante: 0, observacao: it.julgamento || "Defesa acatada." }, "sem_desconto");
    } else if (it.decisao === "NÃO ACATADO") {
      add({ tipo: "decisao_defesa", decisao: "indeferido", valor_resultante: it.valor, observacao: it.julgamento || "Defesa não acatada." }, "defesa_decidida");
      if (l.recurso === "SIM") {
        add({ tipo: "recurso", data: l.dataRecurso, observacao: "Recurso hierárquico (registro do AppSheet)." }, "em_recurso");
        if (l.deliberacaoRecurso) {
          const procedente = /^procedente/i.test(l.deliberacaoRecurso);
          if (procedente) final = 0;
          add({
            tipo: "decisao_recurso", decisao: procedente ? "deferido" : "indeferido", valor_resultante: final,
            observacao: `Deliberação: ${l.deliberacaoRecurso}.`,
          }, procedente ? "sem_desconto" : "recurso_decidido");
        }
      }
    }
    if (l.envioGafcg && final > 0 && (st === "notificado" || st === "defesa_decidida" || st === "recurso_decidido")) {
      add({ tipo: "aplicacao", data: l.envioGafcg, valor_resultante: final, observacao: `Enviado à GAFCG em ${fmtData(l.envioGafcg)} para aplicação no repasse (registro do AppSheet).` }, "aplicado");
    }
  }

  return {
    id_externo: `appsheet:${l.id}:${it.n}`, contrato_id: contrato, origem: it.grupo === "producao" ? "producao" : "indicador",
    ano: l.ano, trimestre: l.trimestre, descricao: `${it.nome} (${l.trimestre}º/${l.ano})`,
    valor: Math.round(it.valor * 100) / 100, valor_final: Math.round(final * 100) / 100, status: st,
    memoria: {
      fonte: "AppSheet", registro: l.id, item: it.n, grupo: it.grupo === "producao" ? "Produção" : "Qualidade",
      julgamento: it.julgamento || null, decisao_planilha: it.decisao || null, compensa: it.compensa,
      valor_pos_compensacao: it.valorPosCompensacao, prazo_compensacao: it.prazoCompensacao, revisa: it.revisa || null,
      revisao_ata: l.revisaoAta || null, tipo_unidade: l.tipo, codigo_unidade: l.codigo, parecer_arquivo: l.parecerArquivo || null,
    },
    eventos: ev,
  };
}

/** Confere os totais que o sistema vai gravar com os da própria planilha. */
export function conferirLinha(l: LinhaHistorico): { apontado: number; acatado: number; efetivado: number; confere: boolean } {
  const itens = l.itens.map((it) => montarItem(l, it, "x"));
  const apontado = itens.reduce((s, i) => s + i.valor, 0);
  const acatado = l.itens.filter((i) => i.decisao === "ACATADO").reduce((s, i) => s + i.valor, 0);
  const efetivado = l.itens.reduce((s, it) => s + (it.decisao === "ACATADO" || (it.grupo === "producao" && it.compensa) ? 0 : it.valor), 0);
  const perto = (a: number, b: number) => Math.abs(a - b) < 0.05;
  return {
    apontado, acatado, efetivado,
    confere: perto(apontado, l.planilha.apontado) && perto(acatado, l.planilha.acatado) && perto(efetivado, l.planilha.efetivado),
  };
}

const soDigitos = (s: string) => s.replace(/[^\d/]/g, "").replace(/^0+/, "");

/** Sugere o contrato de cada código de unidade pelo número do contrato que aparece na coluna C.G. */
export function sugerirMapa(linhas: LinhaHistorico[], contratos: { id: string; numero: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of linhas) {
    if (out[l.codigo] || !/^\d{1,4}\/\d{4}$/.test(l.cg)) continue;
    const c = contratos.find((x) => /^\d{1,4}\/\d{4}$/.test(x.numero.trim()) && soDigitos(x.numero) === soDigitos(l.cg));
    if (c) out[l.codigo] = c.id;
  }
  return out;
}
