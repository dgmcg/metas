import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { carregarContratos, type ContratoResumo } from "../lib/contratos";
import { lerNumero } from "../lib/fichas";
import { carregarRepasses, mesAno, reais, type Repasse } from "../lib/descontos";
import { Aviso, Cabecalho, Campo, Carregando } from "../components/ui";

export default function Repasses() {
  const { perfil } = useSessao();
  const editor = pode(perfil?.acessos ?? {}, "descontos", "edicao");
  const [contratos, setContratos] = useState<ContratoResumo[] | null>(null);
  const [repasses, setRepasses] = useState<Repasse[]>([]);
  const [contrato, setContrato] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ inicio: "", fim: "", valor: "", rateio: "", excluir: false, obs: "" });
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const [c, r] = await Promise.all([carregarContratos(), carregarRepasses()]);
      setContratos(c);
      setRepasses(r);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, []);
  useEffect(() => void carregar(), [carregar]);

  async function salvar() {
    setErro(null);
    setMsg(null);
    const valor = lerNumero(form.valor);
    const rateio = form.rateio ? lerNumero(form.rateio) : 0;
    if (!contrato || !form.inicio || valor === null || rateio === null) return setErro("Preencha contrato, início da vigência e valor mensal.");
    setOcupado(true);
    const r = await supabase.from("contrato_repasses").insert({
      contrato_id: contrato, vigencia_inicio: `${form.inicio}-01`,
      vigencia_fim: form.fim ? fimDoMes(form.fim) : null, valor_mensal: valor, rateio_indireto: rateio,
      excluir_rateio: form.excluir, observacao: form.obs || null,
    });
    if (r.error) {
      setOcupado(false);
      return setErro(mensagemErro(r.error));
    }
    const rc = await supabase.rpc("recalcular_valores", { p_contrato: contrato });
    setOcupado(false);
    setMsg(`Repasse cadastrado.${rc.data ? ` ${rc.data} apontamento(s) ainda não notificado(s) recalculado(s).` : ""}`);
    setForm({ inicio: "", fim: "", valor: "", rateio: "", excluir: false, obs: "" });
    await carregar();
  }

  async function encerrar(r: Repasse) {
    const mes = window.prompt("Último mês desta vigência (AAAA-MM):", new Date().toISOString().slice(0, 7));
    if (!mes || !/^\d{4}-\d{2}$/.test(mes)) return;
    const x = await supabase.from("contrato_repasses").update({ vigencia_fim: fimDoMes(mes) }).eq("id", r.id!);
    if (x.error) return setErro(mensagemErro(x.error));
    await carregar();
  }

  if (!contratos && !erro) return <Carregando />;
  const doContrato = repasses.filter((r) => !contrato || r.contrato_id === contrato);
  const nome = (id: string) => {
    const c = contratos?.find((x) => x.id === id);
    return `${c?.unidade?.sigla || c?.unidade?.nome || ""} · ${c?.numero ?? ""}`;
  };

  return (
    <>
      <p className="nota"><Link to="/descontos">← Descontos</Link></p>
      <Cabecalho
        titulo="Repasses dos contratos"
        sub="Valor mensal de cada contrato por vigência: é a base do desconto em R$. Quando o contrato manda calcular o desconto sem o rateio dos custos indiretos da administração central, informe o rateio e marque a exclusão."
      />
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {msg && <Aviso tipo="ok">{msg}</Aviso>}
      <section className="painel">
        <div className="cab-form">
          <select aria-label="Contrato" value={contrato} onChange={(e) => setContrato(e.target.value)}>
            <option value="">Todos os contratos</option>
            {(contratos ?? []).map((c) => <option key={c.id} value={c.id}>{c.unidade?.sigla || c.unidade?.nome} · {c.numero}</option>)}
          </select>
        </div>
        {doContrato.length === 0 ? <p className="nota">Nenhum repasse cadastrado.</p> : (
          <table className="dados">
            <thead><tr><th>Contrato</th><th>Vigência</th><th>Valor mensal</th><th>Rateio indireto</th><th>Base do desconto</th><th></th></tr></thead>
            <tbody>
              {doContrato.map((r) => (
                <tr key={r.id}>
                  <td>{nome(r.contrato_id)}</td>
                  <td>{mesAno(r.vigencia_inicio)} a {r.vigencia_fim ? mesAno(r.vigencia_fim) : "atual"}</td>
                  <td className="num">{reais(r.valor_mensal)}</td>
                  <td className="num">{reais(r.rateio_indireto)}{r.excluir_rateio ? " (excluído)" : ""}</td>
                  <td className="num"><strong>{reais(r.valor_mensal - (r.excluir_rateio ? r.rateio_indireto : 0))}</strong></td>
                  <td>{editor && !r.vigencia_fim && <button className="botao-link" onClick={() => encerrar(r)}>Encerrar vigência</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editor && (
        <section className="painel">
          <h2>Cadastrar repasse</h2>
          <div className="grade-form">
            <Campo rotulo="Contrato" id="rp-c">
              <select id="rp-c" value={contrato} onChange={(e) => setContrato(e.target.value)}>
                <option value="">Escolha…</option>
                {(contratos ?? []).map((c) => <option key={c.id} value={c.id}>{c.unidade?.sigla || c.unidade?.nome} · {c.numero}</option>)}
              </select>
            </Campo>
            <Campo rotulo="Início da vigência" id="rp-i"><input id="rp-i" type="month" value={form.inicio} onChange={(e) => setForm({ ...form, inicio: e.target.value })} /></Campo>
            <Campo rotulo="Fim (opcional)" id="rp-f"><input id="rp-f" type="month" value={form.fim} onChange={(e) => setForm({ ...form, fim: e.target.value })} /></Campo>
            <Campo rotulo="Valor mensal (R$)" id="rp-v"><input id="rp-v" inputMode="decimal" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} /></Campo>
            <Campo rotulo="Rateio indireto da adm. central (R$)" id="rp-r"><input id="rp-r" inputMode="decimal" value={form.rateio} onChange={(e) => setForm({ ...form, rateio: e.target.value })} /></Campo>
          </div>
          <label className="confirmar">
            <input type="checkbox" checked={form.excluir} onChange={(e) => setForm({ ...form, excluir: e.target.checked })} />
            O contrato manda calcular o desconto sem o rateio indireto
          </label>
          <Campo rotulo="Observação (ex.: termo aditivo de origem)" id="rp-o"><input id="rp-o" value={form.obs} onChange={(e) => setForm({ ...form, obs: e.target.value })} /></Campo>
          <button className="botao primario" disabled={ocupado} onClick={salvar}>{ocupado ? "Salvando…" : "Cadastrar"}</button>
        </section>
      )}
    </>
  );
}

function fimDoMes(aaaamm: string) {
  const [a, m] = aaaamm.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}
