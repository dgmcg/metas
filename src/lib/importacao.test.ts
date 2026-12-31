import { describe, expect, it } from "vitest";
import type { Componente, Versao } from "./fichas";
import type { ItemDetalhado } from "./contratos";
import type { LinhaGrade } from "./fiscalizacao";
import { lerBlocos, lerMetadados, lerNumeroPdf, prepararPedacos, propostas, sugerirAlvos, sugerirLeitura, type Pedaco } from "./importacao";

// Tabela de mentira com o desenho dos pareceres: Período em x≈80, números à direita.
function tabela(p: number, y0: number, codigo: string, titulo: string[], linhas: (string | number)[][], cab: string[] = ["N.º de casos", "Total", "Taxa", "Pontuação Máxima", "Pontuação atingida"]): Pedaco[] {
  const xs = [450, 540, 630, 730, 785];
  const out: Pedaco[] = [
    { p, x: 48, y: y0, w: 15, s: "N.º" },
    { p, x: 78, y: y0, w: 35, s: "Período" },
    { p, x: 139, y: y0, w: 40, s: "Indicador" },
    { p, x: 251, y: y0, w: 25, s: "Meta" },
    ...cab.map((c, i) => ({ p, x: xs[i] - 10, y: y0 - 6, w: 50, s: c })),
  ];
  const meses = ["Abril", "Maio", "Junho"];
  linhas.forEach((l, i) => {
    const y = y0 + 40 + i * 30;
    out.push({ p, x: 82, y, w: 25, s: meses[i] });
    l.forEach((v, k) => out.push({ p, x: xs[k + (5 - l.length)], y, w: 14, s: String(v) }));
    if (titulo[i]) out.push({ p, x: 125, y: y - 6, w: 90, s: titulo[i] });
  });
  out.push({ p, x: 45, y: y0 + 70, w: 18, s: codigo });
  return out;
}

const versao = (nome: string, unidade = "%"): Versao => ({ nome, unidade_medida: unidade, casas_decimais: 2, fonte_verificacao: "SIMAS" }) as Versao;
const comp = (ordem: number, rotulo = "", operador = "<=", valor = 20, pontos_max = 5): Componente =>
  ({ id: `c${ordem}${rotulo}`, ordem, rotulo, tipo_regra: "tudo_ou_nada", operador, valor, faixas: [], pontos_max, meta_texto: "" }) as Componente;
const linha = (chave: string, nome: string, c: Componente | null, tipo: LinhaGrade["tipo"] = "taxa", indicador = chave): LinhaGrade => ({
  chave, nome, categoria: tipo === "producao" ? "quantitativo" : "igq", tipo, componente: c, versao: versao(nome, tipo === "producao" ? "Número absoluto" : "%"), regime: "igq",
  item: { id: chave, indicador_id: indicador, meta_mensal: 100, faixas_repasse: [], urgencia_emergencia: false, desconto_percentual: null, valorado: true } as unknown as ItemDetalhado,
  porMes: Object.fromEntries(["2026-04-01", "2026-05-01", "2026-06-01"].map((m) => [m, { quadro_item_id: chave, componente: c }])),
});

describe("leitura de números e metadados", () => {
  it("números no formato brasileiro", () => {
    expect(lerNumeroPdf("1.568")).toEqual({ n: 1568, pct: false });
    expect(lerNumeroPdf("3,36%")).toEqual({ n: 3.36, pct: true });
    expect(lerNumeroPdf("-2,06")).toEqual({ n: -2.06, pct: false });
    expect(lerNumeroPdf("Pontuação:5")).toBeNull();
    expect(lerNumeroPdf("<=1,66")).toBeNull();
  });
  it("número, período e contrato do parecer", () => {
    const m = lerMetadados("PARECER TÉCNICO CTAI N.º 123/2026 ... Contrato de Gestão n.º 045/2021 ... Período analisado: abril a junho de 2026;");
    expect(m).toMatchObject({ numero: "123/2026", ano: 2026, trimestre: 2, contrato: "045/2021" });
    expect(lerMetadados("PARECER CTAI N.º 9/2025 … 3º trimestre de 2025").trimestre).toBe(3);
  });
  it("junta ligaduras e tira o rodapé do SEI", () => {
    const r = prepararPedacos([
      { p: 1, x: 10, y: 50, w: 12, s: "pro" }, { p: 1, x: 22.5, y: 50, w: 5, s: "fi" }, { p: 1, x: 27.8, y: 50, w: 30, s: "ssional" },
      { p: 1, x: 24, y: 579, w: 400, s: "https://sei.pe.gov.br/sei/controlador.php?x" },
    ]);
    expect(r.map((x) => x.s)).toEqual(["profissional"]);
  });
});

describe("tabelas do parecer", () => {
  const itens = [
    { p: 1, x: 300, y: 20, w: 200, s: "Quadro 03 - Resultados Alcançados" },
    ...tabela(1, 60, "3.1.1", ["Proporção de", "reinternações", "hospitalares"], [[29, 862, "3,36%", 5, 5], [29, 567, "5,11%", 5, 5], [27, 366, "7,38%", 5, 0]]),
    ...tabela(1, 260, "3.1.2", ["Mortalidade", "cirúrgica ASA"], [[0, 113, "0,00%", 4, 4], [1, 126, "0,79%", 4, 4], [0, 113, "0,00%", 4, 4]]),
    ...tabela(2, 60, "3.1.3", ["Mortalidade", "cirúrgica ASA"], [[5, 101, "4,95%", 2, 2], [3, 69, "4,35%", 2, 2], [5, 88, "5,68%", 2, 2]]),
  ];
  const blocos = lerBlocos(itens, 2026);

  it("acha os três blocos com meses, colunas e rótulos", () => {
    expect(blocos.map((b) => [b.quadro, b.codigo, b.linhas.length])).toEqual([["3", "3.1.1", 3], ["3", "3.1.2", 3], ["3", "3.1.3", 3]]);
    expect(blocos[0].titulo).toBe("Proporção de reinternações hospitalares");
    expect(blocos[0].colunas.map((c) => c.valores)).toEqual([[29, 29, 27], [862, 567, 366], [3.36, 5.11, 7.38], [5, 5, 5], [5, 5, 0]]);
    expect(blocos[0].colunas[4].rotulo).toMatch(/atingida/);
    expect(blocos[0].linhas[0].competencia).toBe("2026-04-01");
  });

  it("liga pelo nome e, nas metas da mesma ficha, pela ordem", () => {
    const ls = [
      linha("asa1", "Mortalidade cirúrgica segundo ASA", comp(1, "ASA 1"), "taxa", "asa"),
      linha("asa2", "Mortalidade cirúrgica segundo ASA", comp(2, "ASA 2"), "taxa", "asa"),
      linha("rein", "Reinternação hospitalar em até 30 dias", comp(1)),
      linha("cons", "Consultas médicas", null, "producao"),
    ];
    expect(sugerirAlvos(blocos, ls)).toEqual({ [blocos[0].id]: "rein", [blocos[1].id]: "asa1", [blocos[2].id]: "asa2" });
  });

  it("descobre numerador, denominador e resultado que batem, e confere os pontos", () => {
    const l = linha("rein", "Reinternação", comp(1, "", "<=", 5, 5));
    const leitura = sugerirLeitura(blocos[0], l);
    expect(leitura).toMatchObject({ modo: "razao", colNum: 0, colDen: 1, colRes: 2, colPontos: 4 });
    const ps = propostas(blocos[0], l, leitura, null);
    expect(ps.map((p) => [p.calculado, p.pontos, p.alerta])).toEqual([
      [3.3643, 5, null],
      [5.1146, 0, "pontos no PDF 5 × ficha 0"],
      [7.377, 0, null],
    ]);
  });

  it("impossibilitado de análise exige motivo", () => {
    const imp = lerBlocos([
      { p: 1, x: 300, y: 20, w: 200, s: "Quadro 03" },
      ...tabela(1, 60, "2.1", ["Satisfação do usuário"], [[149, "7,73%"], [130, "6,13%"], [153, "7,50%"]], ["", "", "", "Pesquisas aplicadas", "% de pesquisas"]),
      ...[0, 1, 2].map((i) => ({ p: 1, x: 660, y: 96 + i * 30, w: 60, s: "Impossibilitado" })),
    ], 2026)[0];
    expect(imp.linhas.every((l) => l.impossibilitado)).toBe(true);
    const l = linha("sat", "Satisfação do usuário", comp(1, "", ">=", 90, 8));
    expect(propostas(imp, l, sugerirLeitura(imp, l), null)[0].alerta).toBe("escolha o motivo");
    expect(propostas(imp, l, sugerirLeitura(imp, l), "incompleto")[0]).toMatchObject({ situacao: "impossibilitado", motivo: "incompleto", alerta: null });
  });
});
