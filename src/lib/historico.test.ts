import { describe, expect, it } from "vitest";
import { conferirLinha, dataBr, lerCsv, lerPlanilhaDescontos, montarItem, sugerirMapa, valorBr } from "./historico";

// Cabeçalho mínimo no formato da aba "Desconto" (colunas fora de ordem de propósito)
const cab = ["ID_Desconto", "Unidade", "Tipo", "C.G", "Ano", "Trimestre", "Parecer CTAI",
  "Apontamento 1", "Valor 1", "Decisao1", "julgamento1", "Compensa 1", "Valor PC 1", "Prazo comp1",
  "Apontamento 2", "Valor 2", "Decisao2", "Compensa 2",
  "Apontamento 9", "Valor 9", "Decisao9", "julgamento9", "Apontamento 10", "Valor 10", "Decisao10",
  "Total Apontado", "Total Acatado", "Total Efetivado", "Status da Notificação", "SEI", "Data envio da Notificação", "Prazo para defesa",
  "Fez Defesa?", "Solicitou Recurso?", "Data do Recurso", "deliberação recurso", "Envio a GAFCG"];
const linha = ["ab12", "U008", "HOSPITAL", "023/2022", "2024", "2º trimestre", "Desconto_Files_/ab12.Parecer CTAI.1.pdf",
  "Consultas", "1000,50", "NÃO ACATADO", 'Texto com "aspas", vírgula\ne quebra', "FALSE", "0", "31/12/2024",
  "Cirurgias", "200", "", "TRUE",
  "Satisfação", "300", "ACATADO", "", "Escala", "400", "NÃO ACATADO",
  "R$  1\u00a0900,50", "R$  300,00", "R$  1\u00a0400,50", "OK", "2300000214.000194/2024-91", "22/04/2025", "06/05/2025",
  "TRUE", "SIM", "04/02/2026", "Improcedente", "26/01/2026"];
const csv = [cab, linha].map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\r\n");

describe("histórico do AppSheet", () => {
  it("lê números, datas e CSV com aspas", () => {
    expect(valorBr("R$  1\u00a0309\u00a0079,81")).toBe(1309079.81);
    expect(valorBr("-R$  14 877,39")).toBe(-14877.39);
    expect(valorBr("#VALUE!")).toBeNull();
    expect(dataBr("6/5/2025")).toBe("2025-05-06");
    expect(lerCsv('a,"b,""c""\nd"\r\n1,2')).toEqual([["a", 'b,"c"\nd'], ["1", "2"]]);
  });

  const { linhas } = lerPlanilhaDescontos(csv);
  const l = linhas[0];

  it("monta a linha com os itens de produção e qualidade", () => {
    expect(l).toMatchObject({ id: "ab12", codigo: "U008", ano: 2024, trimestre: 2, recurso: "SIM", envioGafcg: "2026-01-26" });
    expect(l.itens.map((i) => [i.n, i.grupo, i.valor, i.decisao, i.compensa])).toEqual([
      [1, "producao", 1000.5, "NÃO ACATADO", false], [2, "producao", 200, "", true], [9, "qualidade", 300, "ACATADO", false], [10, "qualidade", 400, "NÃO ACATADO", false],
    ]);
  });

  it("transforma em etapas: não acatado com recurso improcedente e envio à GAFCG vira aplicado", () => {
    const i = montarItem(l, l.itens[0], "C");
    expect(i.status).toBe("aplicado");
    expect(i.valor_final).toBe(1000.5);
    expect(i.eventos.map((e) => e.tipo)).toEqual(["geracao", "notificacao", "defesa", "decisao_defesa", "recurso", "decisao_recurso", "aplicacao"]);
    expect(i.eventos[1]).toMatchObject({ data: "2025-04-22", documento_sei: "2300000214.000194/2024-91" });
  });

  it("compensado e acatado zeram o valor", () => {
    expect(montarItem(l, l.itens[1], "C")).toMatchObject({ status: "compensado", valor_final: 0 });
    expect(montarItem(l, l.itens[2], "C")).toMatchObject({ status: "sem_desconto", valor_final: 0 });
  });

  it("confere com os totais da planilha e sugere o contrato pelo número", () => {
    expect(conferirLinha(l)).toMatchObject({ apontado: 1900.5, acatado: 300, efetivado: 1400.5, confere: true });
    expect(sugerirMapa(linhas, [{ id: "x", numero: "23/2022" }, { id: "y", numero: "024/2022" }])).toEqual({ U008: "x" });
  });

  it("recusa arquivo que não é a aba Desconto", () => {
    expect(lerPlanilhaDescontos("a,b\n1,2").avisos[0]).toContain("faltam as colunas");
  });
});
