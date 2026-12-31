import { describe, expect, it } from "vitest";
import type { Componente, Versao } from "./fichas";
import type { DadosTrimestre, LinhaGrade, Resultado } from "./fiscalizacao";
import type { ItemDetalhado, Quadro } from "./contratos";
import { apontamentos, dadosDoParecer, igqDoTrimestre, mudancas, producaoDaLinha, sugerirConsideracoes } from "./trimestre";
import { montarParecer } from "./parecer";

const meses = ["2026-04-01", "2026-05-01", "2026-06-01"];
const versao = (nome: string, unidade = "Número absoluto"): Versao => ({ nome, unidade_medida: unidade, casas_decimais: 2, fonte_verificacao: "SIMAS" }) as Versao;
const item = (id: string, extra: Partial<ItemDetalhado> = {}): ItemDetalhado =>
  ({ id, meta_mensal: 1000, faixas_repasse: [{ de: 85, inclui_de: true, ate: null, inclui_ate: true, pontos: 5 }, { de: 70, inclui_de: true, ate: 85, inclui_ate: false, pontos: 4 }, { de: null, inclui_de: true, ate: 70, inclui_ate: false, pontos: 0 }], urgencia_emergencia: false, desconto_percentual: null, valorado: true, ...extra }) as ItemDetalhado;
const comp: Componente = { id: "c1", ordem: 1, rotulo: "", tipo_regra: "tudo_ou_nada", operador: "<=", valor: 5, faixas: [], pontos_max: 10, meta_texto: "≤ 5%" };

const linhaProd: LinhaGrade = {
  chave: "p", nome: "Consultas", categoria: "quantitativo", tipo: "producao", item: item("qi1"), componente: null, versao: versao("Consultas médicas"), regime: "igq",
  porMes: Object.fromEntries(meses.map((m) => [m, { quadro_item_id: "qi1", componente: null }])),
};
const linhaIgq: LinhaGrade = {
  chave: "q", nome: "Reinternação", categoria: "igq", tipo: "taxa", item: item("qi2"), componente: comp, versao: versao("Taxa de reinternação", "%"), regime: "igq",
  porMes: Object.fromEntries(meses.map((m) => [m, { quadro_item_id: "qi2", componente: comp }])),
};
const r = (qi: string, comp: string | null, m: string, valor: number, pontos: number | null = null, extra: Partial<Resultado> = {}): Resultado => ({
  trimestre_id: "t", competencia: m, quadro_item_id: qi, componente_id: comp, numerador: null, denominador: null, valor, situacao: "apurado", motivo: null, condicao_zera: false, justificativa: null, pontos, cumprida: pontos === null ? null : pontos > 0, ...extra,
});
const quadro = { id: "Q", regime: "igq", tabela_igq: [{ de: 0, inclui_de: true, ate: 5, inclui_ate: true, pontos: 0 }, { de: 6, inclui_de: true, ate: 10, inclui_ate: true, pontos: 10 }] } as unknown as Quadro;

function dados(resultados: Resultado[], extra: Partial<DadosTrimestre> = {}): DadosTrimestre {
  return {
    t: { id: "t", contrato_id: "c", ano: 2026, trimestre: 2, status: "aberto", versao: 0, numero_parecer: null, textos: {}, justificativa_retificacao: null, criado_em: "", validado_por: null, validado_em: null },
    itens: meses.map((m) => ({ competencia: m, quadro_id: "Q", quadro_item_id: "qi1", indicador_id: "i", categoria: "quantitativo", componente_id: null, valorado: true, nome: "" })),
    linhas: [linhaProd, linhaIgq], quadros: [quadro], resultados, entregas: {}, prazos: {}, versoes: [], ...extra,
  };
}

describe("leitura do trimestre", () => {
  const base = [
    r("qi1", null, meses[0], 800), r("qi1", null, meses[1], 800), r("qi1", null, meses[2], 800),
    r("qi2", "c1", meses[0], 3, 10), r("qi2", "c1", meses[1], 7, 0), r("qi2", "c1", meses[2], 2, 10),
  ];

  it("produção: 80% → faixa de 4 de 5, apontamento de 1", () => {
    const p = producaoDaLinha(dados(base), linhaProd);
    expect(p.percentual).toBe(80);
    expect(p.pago).toBe(4);
    expect(p.desconto).toBe(1);
    expect(p.compensavel).toBe(true);
  });

  it("produção: análise suspensa sai da conta; impossibilitado conta zero", () => {
    const x = [...base];
    x[1] = r("qi1", null, meses[1], 0, null, { situacao: "suspenso", valor: null });
    expect(producaoDaLinha(dados(x), linhaProd).percentual).toBe(80);
    x[1] = r("qi1", null, meses[1], 0, null, { situacao: "impossibilitado", motivo: "nao_enviado", valor: null });
    expect(producaoDaLinha(dados(x), linhaProd).percentual).toBe(53.33);
  });

  it("IGQ por mês pela tabela do quadro", () => {
    const g = igqDoTrimestre(dados(base));
    expect(g.map((x) => [x.pontos, x.pago])).toEqual([[10, 10], [0, 0], [10, 10]]);
  });

  it("apontamentos e considerações citam o que falhou", () => {
    const a = apontamentos(dados(base));
    expect(a.some((x) => x.startsWith("Consultas: 80%"))).toBe(true);
    expect(a.some((x) => x.includes("maio") && x.includes("0% do valor global"))).toBe(true);
    const c = sugerirConsideracoes(dados(base));
    expect(c).toContain("Reinternação não atingiu a meta em maio");
  });

  it("retificação: onde se lê / leia-se", () => {
    const antes = base.map((x) => ({ ...x }));
    const depois = base.map((x) => ({ ...x }));
    depois[4] = { ...depois[4], valor: 4, pontos: 10 };
    const d = dados(depois, { versoes: [{ versao: 1, validado_em: "", numero_parecer: "1/2026", resultados: antes }], t: { ...dados([]).t, status: "em_retificacao", versao: 1 } });
    expect(mudancas(d)).toEqual([{ item: "Reinternação – maio", onde: "7% (0 pontos)", leia: "4% (10 pontos)" }]);
  });

  it("parecer com quadros e minuta", () => {
    const html = montarParecer(dadosDoParecer(dados(base), { unidade: "Hospital X", oss: "OSS Y", contrato: "001/2020" }, "10/2026", false));
    expect(html).toContain("PARECER TÉCNICO CTAI N.º 10/2026");
    expect(html).toContain("Quadro 01 - Resultados Alcançados");
    expect(html).toContain("80,00%");
    expect(html).toContain("MINUTA");
    expect(html).toContain("abril (10), maio (0) e junho (10)");
  });
});
