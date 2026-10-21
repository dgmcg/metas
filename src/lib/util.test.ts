import { describe, expect, it } from "vitest";
import { competenciasRecentes, dataPorExtenso, gerarSenhaTemporaria, nomeCompetencia, problemaSenha } from "./util";
import { pode, podeEditarCadastros } from "./areas";

describe("datas", () => {
  it("nomeia a competência", () => {
    expect(nomeCompetencia("2026-08-01")).toBe("agosto/2026");
  });
  it("escreve o dia da semana certo", () => {
    expect(dataPorExtenso("2026-09-21")).toBe("21/09/2026 (segunda-feira)");
    expect(dataPorExtenso("2026-06-20")).toBe("20/06/2026 (sábado)");
  });
  it("lista competências recentes começando no mês atual", () => {
    const l = competenciasRecentes(3, new Date(2026, 0, 15));
    expect(l).toEqual(["2026-01-01", "2025-12-01", "2025-11-01"]);
  });
});

describe("senhas", () => {
  it("exige tamanho e mistura", () => {
    expect(problemaSenha("curta1")).not.toBeNull();
    expect(problemaSenha("somenteletrasaqui")).not.toBeNull();
    expect(problemaSenha("letras1234numeros")).toBeNull();
  });
  it("gera senha temporária válida", () => {
    for (let i = 0; i < 50; i++) expect(problemaSenha(gerarSenhaTemporaria())).toBeNull();
  });
});

describe("acessos", () => {
  it("consulta não vale como edição", () => {
    expect(pode({ modelagem: "consulta" }, "modelagem", "edicao")).toBe(false);
    expect(pode({ modelagem: "edicao" }, "modelagem", "consulta")).toBe(true);
    expect(pode({}, "admin")).toBe(false);
  });
  it("cadastros editáveis por admin, acervo ou modelagem", () => {
    expect(podeEditarCadastros({ monitoramento: "edicao" })).toBe(false);
    expect(podeEditarCadastros({ acervo: "edicao" })).toBe(true);
  });
});
