import { describe, expect, it } from "vitest";
import type { Componente, Versao } from "./fichas";
import type { ContratoResumo, ItemDetalhado, Quadro } from "./contratos";
import { alertas, igqMensal, limiteValidacao, mesCurto, mesesAte, montarSeries, ranking, type Painel, type Ponto } from "./monitoramento";

const comp = (id: string, pontos_max = 10, valor = 5): Componente =>
  ({ id, ordem: 1, rotulo: "", tipo_regra: "tudo_ou_nada", operador: "<=", valor, faixas: [], pontos_max, meta_texto: `≤ ${valor}` }) as Componente;
const item = (id: string, nome: string, categoria: "igq" | "quantitativo", c: Componente | null, extra: Partial<ItemDetalhado> = {}): ItemDetalhado =>
  ({ id, quadro_id: "Q", indicador_id: `ind-${nome}`, ficha_versao_id: `v-${id}`, nome_curto: nome, categoria, valorado: true, meta_mensal: 100, comps: c ? [c] : [], ...extra }) as ItemDetalhado;

const itens: Record<string, ItemDetalhado> = {
  iA: item("iA", "Infecção urinária", "igq", comp("cA")),
  iB: item("iB", "Infecção corrente sanguínea", "igq", comp("cB")),
  iP: item("iP", "Consultas", "quantitativo", null),
};
const versoes: Record<string, Versao> = Object.fromEntries(Object.values(itens).map((i) => [i.ficha_versao_id, { id: i.ficha_versao_id, unidade_medida: "%", casas_decimais: 2 } as Versao]));
const meses = mesesAte(new Date(2026, 6, 15), 6); // jan a jun/2026

function pt(contrato: string, qi: string, m: string, valor: number, pontos: number | null, extra: Partial<Ponto> = {}): Ponto {
  const it = itens[qi];
  return {
    contrato_id: contrato, competencia: m, quadro_item_id: qi, indicador_id: it.indicador_id, componente_id: it.comps[0]?.id ?? null,
    ficha_versao_id: it.ficha_versao_id, numerador: null, denominador: null, valor, situacao: "apurado", motivo: null, condicao_zera: false,
    pontos, cumprida: pontos === null ? null : pontos > 0, ...extra,
  };
}

const contrato = (id: string, tipo = "T1"): ContratoResumo => ({ id, numero: id, modelo: "regular", unidade: { id, nome: `Unidade ${id}`, sigla: id, tipo_servico_id: tipo }, oss: { id: "o", nome: "OSS" } }) as unknown as ContratoResumo;
const quadro = { id: "Q", contrato_id: "C1", regime: "igq", status: "contratual", vigencia_inicio: "2026-01-01", vigencia_fim: null,
  tabela_igq: [{ de: 0, inclui_de: true, ate: 9, inclui_ate: true, pontos: 0 }, { de: 10, inclui_de: true, ate: 20, inclui_ate: true, pontos: 10 }] } as unknown as Quadro;

function painel(pontos: Ponto[], extra: Partial<Painel> = {}): Painel {
  return {
    desde: meses[0], contratos: ["C1", "C2", "C3"].map((c) => contrato(c)), tipos: [{ id: "T1", nome: "Hospital" }],
    quadros: [quadro], itens, versoes, pontos, series: montarSeries(pontos, itens, versoes),
    trimestres: [{ contrato_id: "C1", ano: 2026, trimestre: 1, status: "validado", versao: 1 }, { contrato_id: "C1", ano: 2026, trimestre: 2, status: "validado", versao: 1 }],
    ...extra,
  };
}

describe("séries e IGQ", () => {
  const ps = meses.flatMap((m, i) => [pt("C1", "iA", m, 2, 10), pt("C1", "iB", m, i, i < 5 ? 10 : 0), pt("C1", "iP", m, 90 + i * 5, null)]);
  const p = painel(ps);

  it("uma série por indicador, com estado de cada mês", () => {
    expect(p.series.map((s) => [s.nome, s.tipo, s.meses.length])).toEqual([["Infecção urinária", "taxa", 6], ["Infecção corrente sanguínea", "taxa", 6], ["Consultas", "producao", 6]]);
    expect(p.series[1].meses.map((m) => m.estado)).toEqual(["ok", "ok", "ok", "ok", "ok", "ruim"]);
    // produção: % da meta mensal (100): 90 ruim, 95 parcial, 100+ ok
    expect(p.series[2].meses.map((m) => m.estado)).toEqual(["parcial", "parcial", "ok", "ok", "ok", "ok"]);
  });

  it("IGQ mensal pela tabela do quadro", () => {
    expect(igqMensal(p, "C1").map((g) => [mesCurto(g.competencia), g.pontos, g.pago])).toEqual([
      ["jan/26", 20, 10], ["fev/26", 20, 10], ["mar/26", 20, 10], ["abr/26", 20, 10], ["mai/26", 20, 10], ["jun/26", 10, 10],
    ]);
  });

  it("ranking usa o último trimestre completo", () => {
    const r = ranking(p);
    expect(r[0].grupo).toBe("Hospital");
    expect(r[0].posicoes[0]).toMatchObject({ ano: 2026, trimestre: 2, nota: 16.67 });
  });

  it("quebra de série quando a ficha muda", () => {
    const ps2 = [pt("C1", "iA", meses[0], 1, 10), pt("C1", "iA", meses[1], 1, 10, { ficha_versao_id: "v-nova" })];
    expect(montarSeries(ps2, itens, versoes)[0].quebras).toEqual([meses[1]]);
  });
});

describe("alertas", () => {
  it("persistente, infecções no mesmo mês e denominador repetido", () => {
    const ps = meses.flatMap((m, i) => [
      pt("C1", "iA", m, 9, i >= 3 ? 0 : 10, { numerador: 9, denominador: 100 }),
      pt("C1", "iB", m, 9, i >= 3 ? 0 : 10, { numerador: 9, denominador: 100 + i }),
    ]);
    const a = alertas(painel(ps), new Date(2026, 6, 15));
    const tipos = a.map((x) => x.tipo);
    expect(tipos.filter((t) => t === "persistente")).toHaveLength(2);
    expect(tipos.filter((t) => t === "infeccoes")).toHaveLength(1);
    expect(a.find((x) => x.tipo === "infeccoes")?.detalhe).toMatch(/^jun\/26 \(2\), mai\/26 \(2\), abr\/26 \(2\)/);
    const den = a.find((x) => x.tipo === "escondido");
    expect(den?.titulo).toContain("Infecção urinária");
    expect(den?.detalhe).toContain("Mesmo denominador (100)");
  });

  it("salto abrupto e valor negativo", () => {
    const vals = [5, 5.2, 4.8, 5.1, 4.9, 5, 12];
    const ms = mesesAte(new Date(2026, 7, 15), 7);
    const ps = ms.map((m, i) => pt("C1", "iA", m, vals[i], 10));
    ps.push(pt("C1", "iB", ms[0], -2, 10));
    const a = alertas(painel(ps), new Date(2026, 7, 15));
    expect(a.find((x) => x.tipo === "salto")?.detalhe).toContain("jul/26: 12");
    expect(a.find((x) => x.tipo === "escondido")?.detalhe).toContain("Valor negativo");
  });

  it("sinal de rede e indicador sem poder de diferenciação", () => {
    const fora = ["C1", "C2", "C3"].map((c) => pt(c, "iA", meses[5], 9, 0));
    const ok = ["C1", "C2", "C3"].flatMap((c) => meses.map((m) => pt(c, "iB", m, 1, 10)));
    const a = alertas(painel([...fora, ...ok]), new Date(2026, 6, 15));
    expect(a.find((x) => x.tipo === "rede")?.titulo).toBe("Infecção urinária: 3 unidades fora da meta em jun/26");
    expect(a.find((x) => x.tipo === "sem_diferenciacao")?.titulo).toContain("Infecção corrente sanguínea");
  });

  it("trimestre encerrado sem validação vira lacuna", () => {
    expect(limiteValidacao(2026, 3) < new Date(2026, 10, 1)).toBe(true);
    const a = alertas(painel([]), new Date(2026, 11, 31));
    expect(a.find((x) => x.tipo === "lacuna")?.detalhe).toBe("Trimestres: 3º/2026. O painel só mostra dado validado.");
  });
});
