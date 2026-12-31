import { describe, expect, it } from "vitest";
import {
  conferir, lacunas, lerNumero, linhasRegra, numeroBr, pontuar, sobrepoem, textoFaixa,
  type Componente, type Faixa, type Versao,
} from "./fichas";

const F = (de: number | null, ate: number | null, pontos: number, inclui_de = true, inclui_ate = true): Faixa =>
  ({ de, ate, pontos, inclui_de, inclui_ate });

// PAV do 11º TA: ≤ 7,76 = 5; > 7,76 e ≤ 13,76 = 3; > 13,76 = 0
const pav: Componente = {
  ordem: 1, rotulo: "", tipo_regra: "faixas", operador: null, valor: null, pontos_max: 5, meta_texto: "≤ 7,76",
  faixas: [F(null, 7.76, 5), F(7.76, 13.76, 3, false), F(13.76, null, 0, false)],
};

// Educação permanente: ≥ 90 = 8; ≥ 80 e < 90 = 4; ≥ 70 e < 80 = 2; < 70 = 0
const ep: Componente = {
  ordem: 1, rotulo: "", tipo_regra: "faixas", operador: null, valor: null, pontos_max: 8, meta_texto: "90% a 100%",
  faixas: [F(90, null, 8), F(80, 90, 4, true, false), F(70, 80, 2, true, false), F(null, 70, 0, true, false)],
};

const fichaOk: Partial<Versao> = {
  versao: 1, nome: "X", objetivo: "Y", conceituacao: "Z", metodo_calculo: "N/D", unidade_medida: "%",
  polaridade: "maior_melhor", fonte_verificacao: "SIMAS", importancia: "I", numerador: "N", tipos_servico: ["a"],
};

describe("números em português", () => {
  it("lê vírgula e ponto", () => {
    expect(lerNumero("1,66")).toBe(1.66);
    expect(lerNumero("1.66")).toBe(1.66);
    expect(lerNumero("1.000,5")).toBe(1000.5);
    expect(lerNumero(" ")).toBeNull();
    expect(lerNumero("abc")).toBeNull();
  });
  it("escreve com vírgula", () => {
    expect(numeroBr(7.76)).toBe("7,76");
    expect(numeroBr(null)).toBe("—");
  });
});

describe("pontuação", () => {
  it("faixas da PAV respeitam os limites", () => {
    expect(pontuar(pav, 7.76)).toBe(5);
    expect(pontuar(pav, 7.77)).toBe(3);
    expect(pontuar(pav, 13.76)).toBe(3);
    expect(pontuar(pav, 13.77)).toBe(0);
    expect(pontuar(pav, 0)).toBe(5);
  });
  it("faixas da educação permanente não têm buraco em 89,95", () => {
    expect(pontuar(ep, 100)).toBe(8);
    expect(pontuar(ep, 90)).toBe(8);
    expect(pontuar(ep, 89.95)).toBe(4);
    expect(pontuar(ep, 69.99)).toBe(0);
  });
  it("tudo ou nada e envio", () => {
    const tn: Componente = { ...pav, tipo_regra: "tudo_ou_nada", operador: "<=", valor: 20, faixas: [] };
    expect(pontuar(tn, 20)).toBe(5);
    expect(pontuar(tn, 20.1)).toBe(0);
    const en: Componente = { ...pav, tipo_regra: "envio", faixas: [] };
    expect(pontuar(en, 1)).toBe(5);
    expect(pontuar(en, 0)).toBe(0);
  });
  it("sem resultado vale zero", () => {
    expect(pontuar(pav, null)).toBe(0);
  });
});

describe("faixas", () => {
  it("descreve em texto", () => {
    expect(textoFaixa(F(7.76, 13.76, 3, false))).toBe("> 7,76 e ≤ 13,76");
    expect(textoFaixa(F(null, 1.66, 5))).toBe("≤ 1,66");
    expect(textoFaixa(F(90, null, 8))).toBe("≥ 90");
  });
  it("encontra sobreposição", () => {
    expect(sobrepoem(F(80, 90, 4), F(90, null, 8))).toBe(true);
    expect(sobrepoem(F(80, 90, 4, true, false), F(90, null, 8))).toBe(false);
  });
  it("encontra lacunas como o 89,9 escrito no TA", () => {
    const escritoNoTA = [F(90, 100, 8), F(80, 89.9, 4), F(70, 79.9, 2), F(null, 70, 0, true, false)];
    expect(lacunas(escritoNoTA)).toEqual(["entre 79,9 e 80", "entre 89,9 e 90", "acima de 100"]);
    expect(lacunas(ep.faixas)).toEqual([]);
    expect(lacunas(pav.faixas)).toEqual([]);
  });
  it("monta as linhas do anexo da maior para a menor pontuação", () => {
    expect(linhasRegra(pav)).toEqual(["≤ 7,76: 5 pontos", "> 7,76 e ≤ 13,76: 3 pontos", "> 13,76: 0 pontos"]);
  });
});

describe("conferência da ficha", () => {
  it("ficha completa passa", () => {
    const r = conferir(fichaOk, [pav], "igq");
    expect(r.bloqueios).toEqual([]);
  });
  it("aponta sobreposição e pontuação máxima diferente", () => {
    const ruim: Componente = { ...ep, pontos_max: 10, faixas: [F(90, null, 8), F(80, 90, 4)] };
    const r = conferir(fichaOk, [ruim], "igq");
    expect(r.bloqueios.some((b) => b.includes("se sobrepõem"))).toBe(true);
    expect(r.bloqueios.some((b) => b.includes("pontuação máxima é 10"))).toBe(true);
  });
  it("versão 2 exige motivo", () => {
    const r = conferir({ ...fichaOk, versao: 2 }, [pav], "igq");
    expect(r.bloqueios).toContain("Explique o que mudou em relação à versão anterior.");
  });
  it("indicador do IGQ sem meta é bloqueado; quantitativo não", () => {
    expect(conferir(fichaOk, [], "igq").bloqueios).toContain("Cadastre a meta e a pontuação.");
    expect(conferir(fichaOk, [], "quantitativo").bloqueios).toEqual([]);
  });
});
