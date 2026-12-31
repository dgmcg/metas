export type Area = "modelagem" | "acervo" | "fiscalizacao" | "monitoramento" | "descontos" | "admin";
export type Nivel = "consulta" | "edicao";
export type Acessos = Partial<Record<Area, Nivel>>;

/** Última fase já entregue. Áreas de fases seguintes aparecem como "em construção". */
export const FASE_ATUAL = 6;

export const AREAS: { id: Area; nome: string; descricao: string; fase: number }[] = [
  { id: "modelagem", nome: "Modelagem", descricao: "Catálogo de indicadores, fichas técnicas e anexos.", fase: 2 },
  { id: "acervo", nome: "Acervo contratual", descricao: "Contratos, termos aditivos e demais instrumentos.", fase: 3 },
  { id: "fiscalizacao", nome: "Fiscalização CTAI", descricao: "Lançamento mensal, validação e parecer.", fase: 4 },
  { id: "monitoramento", nome: "Monitoramento", descricao: "Painel, ranking, alertas e leitura dos resultados.", fase: 5 },
  { id: "descontos", nome: "Descontos", descricao: "Apuração dos apontamentos de desconto.", fase: 6 },
  { id: "admin", nome: "Administração", descricao: "Usuários, acessos, calendário e auditoria.", fase: 1 },
];

/** Onde cada área abre, para as fases já entregues. */
export const ROTA_AREA: Partial<Record<Area, string>> = {
  modelagem: "/modelagem",
  acervo: "/acervo",
  fiscalizacao: "/fiscalizacao",
  monitoramento: "/monitoramento",
  descontos: "/descontos",
  admin: "/admin/usuarios",
};

export function nomeArea(a: string): string {
  return AREAS.find((x) => x.id === a)?.nome ?? a;
}

export function pode(acessos: Acessos, area: Area, nivel: Nivel = "consulta"): boolean {
  const n = acessos[area];
  if (!n) return false;
  return nivel === "consulta" ? true : n === "edicao";
}

/** Cadastros base (OSS, unidades, contratos): ler com qualquer área; editar com admin, acervo ou modelagem. */
export function podeEditarCadastros(acessos: Acessos): boolean {
  return pode(acessos, "admin", "edicao") || pode(acessos, "acervo", "edicao") || pode(acessos, "modelagem", "edicao");
}
