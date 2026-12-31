import { describe, expect, it } from "vitest";
import { calcularValor, cumpre, mesesDoTrimestre, numerosColados, pontosLancamento, producaoTrimestre, valorFaixas } from "./apuracao";
import type { Componente, Faixa } from "./fichas";

const F = (de: number | null, ate: number | null, pontos: number, inclui_de = true, inclui_ate = true): Faixa => ({ de, ate, pontos, inclui_de, inclui_ate });
const comp = (m: Partial<Componente>): Componente => ({ ordem: 1, rotulo: "", tipo_regra: "faixas", operador: null, valor: null, faixas: [], pontos_max: 5, meta_texto: "", ...m });
const lanc = { numerador: null, denominador: null, valor: null, situacao: "apurado" as const, motivo: null, condicao_zera: false, justificativa: null };

// Números do Parecer CTAI 223/2026 (HMA, 2º trimestre de 2026)
describe("conferência com o Parecer 223/2026", () => {
  it("produção: consultas médicas = 101,28%", () => {
    const r = producaoTrimestre({ meta_mensal: 1568, faixas_repasse: [F(85, null, 3), F(70, 85, 2, true, false), F(null, 70, 0, true, false)], urgencia_emergencia: false }, [1585, 1591, 1588]);
    expect(r.percentual).toBe(101.28);
    expect(r.cumprida).toBe(true);
    expect(r.excedente).toBe(0);
  });
  it("produção: urologia = 265,56%, com excedente", () => {
    const r = producaoTrimestre({ meta_mensal: 30, faixas_repasse: [F(85, null, 1), F(null, 85, 0, true, false)], urgencia_emergencia: false }, [79, 79, 81]);
    expect(r.percentual).toBe(265.56);
    expect(r.excedente).toBe(135); // 239 − 115% de 90 (103,5), em unidades inteiras
  });
  it("urgência e emergência não tem excedente nem compensação", () => {
    const r = producaoTrimestre({ meta_mensal: 2100, faixas_repasse: [F(85, null, 5), F(null, 85, 0, true, false)], urgencia_emergencia: true }, [3428, 3362, 3250]);
    expect(r.percentual).toBe(159.37);
    expect(r.excedente).toBe(0);
  });
  it("reinternação abril: 29 ÷ 862 = 3,36% → 5 pontos", () => {
    const c = comp({ tipo_regra: "tudo_ou_nada", operador: "<=", valor: 20, pontos_max: 5 });
    const r = pontosLancamento(c, { ...lanc, numerador: 29, denominador: 862 }, "%");
    expect(r.valor).toBe(3.3643);
    expect(r.pontos).toBe(5);
  });
  it("IPCS abril: 2 ÷ 659 × 1.000 = 3,03 → 6 pontos", () => {
    const c = comp({ pontos_max: 6, faixas: [F(null, 3.63, 6), F(3.63, 7.1, 3, false), F(7.1, null, 0, false)] });
    const r = pontosLancamento(c, { ...lanc, numerador: 2, denominador: 659 }, "por 1.000 cateter venoso central-dia");
    expect(r.valor).toBe(3.0349);
    expect(r.pontos).toBe(6);
  });
  it("educação permanente abril 79,31% → 2 pontos (Anexo III)", () => {
    const c = comp({ pontos_max: 8, faixas: [F(90, null, 8), F(80, 90, 4, true, false), F(70, 80, 2, true, false), F(null, 70, 0, true, false)] });
    expect(pontosLancamento(c, { ...lanc, valor: 79.31 }, "%").pontos).toBe(2);
    expect(cumpre(c, 79.31)).toBe(false);
    expect(cumpre(c, 146.15)).toBe(true);
  });
  it("IGQ 92 paga 10% e 79 paga 6%", () => {
    const tabela = [F(90, null, 10), F(80, 90, 8, true, false), F(70, 80, 6, true, false), F(null, 70, 0, true, false)];
    expect(valorFaixas(tabela, 92)).toBe(10);
    expect(valorFaixas(tabela, 79)).toBe(6);
  });
});

describe("regras gerais", () => {
  it("impossibilitado e condição não atendida zeram", () => {
    const c = comp({ tipo_regra: "envio", pontos_max: 4 });
    expect(pontosLancamento(c, { ...lanc, valor: 1, situacao: "impossibilitado", motivo: "nao_enviado" }, "").pontos).toBe(0);
    expect(pontosLancamento(c, { ...lanc, valor: 1, condicao_zera: true, justificativa: "x" }, "").pontos).toBe(0);
    expect(pontosLancamento(c, { ...lanc, valor: 1 }, "").pontos).toBe(4);
  });
  it("denominador zero dá resultado zero", () => {
    expect(calcularValor(0, 0, "%")).toBe(0);
  });
  it("produção abaixo de 85% fica sujeita a compensação", () => {
    const r = producaoTrimestre({ meta_mensal: 100, faixas_repasse: [F(85, null, 4), F(70, 85, 3, true, false), F(null, 70, 0, true, false)], urgencia_emergencia: false }, [80, 80, 80]);
    expect(r.pago).toBe(3);
    expect(r.desconto).toBe(1);
    expect(r.compensavel).toBe(true);
  });
  it("mês suspenso sai da conta do trimestre", () => {
    const r = producaoTrimestre({ meta_mensal: 100, faixas_repasse: [F(85, null, 4)], urgencia_emergencia: false }, [100, null, 90]);
    expect(r.meses).toBe(2);
    expect(r.percentual).toBe(95);
  });
  it("meses do trimestre", () => {
    expect(mesesDoTrimestre(2026, 2)).toEqual(["2026-04-01", "2026-05-01", "2026-06-01"]);
  });
  it("lê números colados de planilha e do SIMAS", () => {
    expect(numerosColados("1.585\t1.591\t1.588")).toEqual([1585, 1591, 1588]);
    expect(numerosColados("3,36%\n5,11%\n7,38%")).toEqual([3.36, 5.11, 7.38]);
  });
});
