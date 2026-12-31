import { describe, expect, it } from "vitest";
import { csvApontamentos, PROXIMAS, resumo, STATUS, type Apontamento } from "./descontos";

const ap = (p: Partial<Apontamento>): Apontamento => ({
  id: "a", contrato_id: "c", trimestre_id: "t", versao_trimestre: 1, numero_parecer: "10/2026", origem: "igq", indicador_id: null,
  competencia: "2026-04-01", ano: 2026, trimestre: 2, descricao: "IGQ de 04/2026: 79 pontos", percentual: 4, meses_base: ["2026-04-01"],
  base_total: 900000, valor_calculado: 36000, valor_final: 36000, memoria: {}, compensavel: false, compensar_ate: null,
  status: "apontado", criado_em: "", atualizado_em: "", id_externo: null, ...p,
});

describe("descontos", () => {
  it("resumo separa em andamento, aplicado e compensado", () => {
    const r = resumo([ap({}), ap({ status: "aplicado", valor_final: 10000 }), ap({ status: "compensado", valor_final: 0, valor_calculado: 5000 }), ap({ valor_final: null })]);
    expect(r).toEqual({ emAberto: 36000, aplicado: 10000, semValor: 1, compensado: 5000 });
  });
  it("planilha abre no Excel (BOM, ponto e vírgula, decimal com vírgula)", () => {
    const csv = csvApontamentos([ap({ descricao: 'Texto; com "aspas"' })], () => "HMA");
    expect(csv.startsWith("\ufeffUnidade;Ano")).toBe(true);
    expect(csv).toContain('HMA;2026;2º;04/2026;IGQ (mês);"Texto; com ""aspas""";10/2026;4,00;900000,00;36000,00;36000,00;Apontado');
  });
  it("etapas encerradas não têm próximo passo", () => {
    for (const s of Object.keys(STATUS) as (keyof typeof STATUS)[]) expect(PROXIMAS[s].length === 0).toBe(!STATUS[s].aberto);
  });
});
