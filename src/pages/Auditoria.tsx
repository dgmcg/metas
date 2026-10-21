import { useCallback, useEffect, useState } from "react";
import { supabase, mensagemErro } from "../lib/supabase";
import { dataHora } from "../lib/util";
import { Aviso, Cabecalho, Carregando } from "../components/ui";

interface Evento {
  id: number;
  momento: string;
  usuario_id: string | null;
  papel: string;
  tabela: string;
  operacao: string;
  registro_id: string | null;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
}

const OPERACAO: Record<string, string> = {
  INSERT: "Inclusão",
  UPDATE: "Alteração",
  DELETE: "Exclusão",
  CRIAR_LOGIN: "Login criado",
  REDEFINIR_SENHA: "Senha redefinida",
  BLOQUEAR_LOGIN: "Login bloqueado",
  DESBLOQUEAR_LOGIN: "Login liberado",
};

const TABELAS = ["", "usuarios", "acessos", "auth.users", "oss", "tipos_servico", "unidades", "contratos", "calendario"];

function diferencas(e: Evento): string {
  if (e.operacao === "UPDATE" && e.antes && e.depois) {
    const mudou = Object.keys(e.depois).filter(
      (k) => k !== "atualizado_em" && JSON.stringify(e.antes![k]) !== JSON.stringify(e.depois![k]),
    );
    return mudou.map((k) => `${k}: ${JSON.stringify(e.antes![k])} → ${JSON.stringify(e.depois![k])}`).join("; ");
  }
  const base = e.depois ?? e.antes ?? {};
  const chaves = ["nome", "numero", "descricao", "data", "area", "nivel", "email", "status"].filter((k) => k in base);
  return chaves.map((k) => `${k}: ${JSON.stringify(base[k])}`).join("; ");
}

export default function Auditoria() {
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [tabela, setTabela] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    let q = supabase.from("auditoria").select("*").order("momento", { ascending: false }).limit(300);
    if (tabela) q = q.eq("tabela", tabela);
    const [r, u] = await Promise.all([q, supabase.from("usuarios").select("id, nome, email")]);
    if (r.error) return setErro(mensagemErro(r.error));
    setEventos(r.data as Evento[]);
    const m: Record<string, string> = {};
    for (const x of u.data ?? []) m[x.id] = x.nome || x.email;
    setNomes(m);
  }, [tabela]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <>
      <Cabecalho titulo="Auditoria" sub="Registro automático de cada inclusão, alteração e exclusão. Ninguém consegue editar ou apagar este histórico." />
      <section className="painel">
        <div className="cab-tabela">
          <div className="linha-botoes">
            <label htmlFor="filtro-tabela" className="nota">Tabela</label>
            <select id="filtro-tabela" value={tabela} onChange={(e) => setTabela(e.target.value)}>
              {TABELAS.map((t) => (
                <option key={t} value={t}>{t || "Todas"}</option>
              ))}
            </select>
          </div>
          <span className="nota">Últimos 300 eventos</span>
        </div>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {!eventos ? (
          <Carregando />
        ) : (
          <div className="tabela-rolagem">
            <table className="dados">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Quem</th>
                  <th>O quê</th>
                  <th>Onde</th>
                  <th>Detalhe</th>
                </tr>
              </thead>
              <tbody>
                {eventos.map((e) => (
                  <tr key={e.id}>
                    <td className="mono">{dataHora(e.momento)}</td>
                    <td>{e.usuario_id ? nomes[e.usuario_id] ?? e.usuario_id.slice(0, 8) : `sistema (${e.papel})`}</td>
                    <td>{OPERACAO[e.operacao] ?? e.operacao}</td>
                    <td className="mono">{e.tabela}</td>
                    <td className="detalhe">{diferencas(e) || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
