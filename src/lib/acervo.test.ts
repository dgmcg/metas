import { describe, expect, it } from "vitest";
import { limparPaginas, linhasComTermo, nomeInstrumento, sugerirDados, sumario } from "./acervo";

const cab = "20/10/2026, 11:32 SEI/GOVPE - 74242255 - GOVPE - Termo Aditivo ao Contrato";
const url = "https://sei.pe.gov.br/sei/controlador.php?acao=procedimento_trabalhar&id=1 1/92";
const paginas = [
  `${cab}\n11º TERMO ADITIVO AO CONTRATO DE GESTÃO Nº 023/2022, QUE ENTRE SI ESTABELECEM\nDocumentos do Processo nº\n2300002754.000008/2025-13.\nCLÁUSULA PRIMEIRA – DO OBJETO\n1.1. Constitui objeto do presente Termo Aditivo a atualização dos Indicadores do Índice Global de Qualidade e Ajustes nos Anexos Técnicos. Outra frase.\n${url}`,
  `${cab}\nCLÁUSULA SEGUNDA – DA VIGÊNCIA\n2.1. O presente TERMO ADITIVO terá seu termo inicial em 01/11/2025 e termo final ...\nconforme o Anexo III deste Termo Aditivo.\n${url.replace("1/92", "2/92")}`,
  `${cab}\nANEXO TÉCNICO III DO CONTRATO\nIntervalo de substituição de leitos\n${url.replace("1/92", "3/92")}`,
];

describe("limpeza do texto do PDF", () => {
  const texto = limparPaginas(paginas);
  it("tira cabeçalho e rodapé do SEI e marca as páginas", () => {
    expect(texto).not.toContain("sei.pe.gov.br");
    expect(texto).not.toContain("20/10/2026, 11:32");
    expect(texto.split("\n").filter((l) => l.startsWith("[[página"))).toEqual(["[[página 1]]", "[[página 2]]", "[[página 3]]"]);
  });
  it("monta o sumário só com títulos, sem as referências do meio do texto", () => {
    expect(sumario(texto).map((s) => [s.titulo, s.pagina])).toEqual([
      ["CLÁUSULA PRIMEIRA – DO OBJETO", 1],
      ["CLÁUSULA SEGUNDA – DA VIGÊNCIA", 2],
      ["ANEXO TÉCNICO III DO CONTRATO", 3],
    ]);
  });
  it("sugere os dados do instrumento", () => {
    const s = sugerirDados(limparPaginas(paginas));
    expect(s.tipo).toBe("termo_aditivo");
    expect(s.numero).toBe("11º");
    expect(s.contrato).toBe("023/2022");
    expect(s.processo_sei).toBe("2300002754.000008/2025-13");
    expect(s.vigencia_inicio).toBe("2025-11-01");
    expect(s.objeto).toBe("Atualização dos Indicadores do Índice Global de Qualidade e Ajustes nos Anexos Técnicos.");
  });
  it("o número do documento SEI vem do cabeçalho original", () => {
    expect(sugerirDados(paginas.join("\n")).documento_sei).toBe("74242255");
  });
  it("junta a linha que continua a frase anterior", () => {
    const t = limparPaginas(["Esse índice será composto pelos\nseguintes indicadores:\nQUADRO 1\nTaxa de quedas"]);
    expect(t.split("\n")).toEqual(["[[página 1]]", "Esse índice será composto pelos seguintes indicadores:", "QUADRO 1", "Taxa de quedas"]);
  });
  it("busca ignora acentos e maiúsculas", () => {
    expect(linhasComTermo(texto, "SUBSTITUICAO").length).toBe(1);
    expect(linhasComTermo(texto, "vigência").length).toBe(1);
  });
});

describe("nomes", () => {
  it("monta o nome do instrumento", () => {
    expect(nomeInstrumento({ tipo: "termo_aditivo", numero: "11º" })).toBe("11º termo aditivo");
    expect(nomeInstrumento({ tipo: "contrato", numero: "" })).toBe("Contrato de gestão");
  });
});
