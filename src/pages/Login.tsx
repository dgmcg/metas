import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { supabase, mensagemErro, ambiente } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { Aviso, Campo } from "../components/ui";

export default function Login() {
  const { sessao, perfil } = useSessao();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (sessao && perfil) return <Navigate to={perfil.deve_trocar_senha ? "/trocar-senha" : "/"} replace />;

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setEnviando(false);
    if (error) setErro(mensagemErro(error));
  }

  return (
    <main className="centro">
      <form className="cartao-login" onSubmit={entrar}>
        <div className="login-marca">
          <span className="eyebrow">DGMCG · SES-PE</span>
          <h1>Sistema de Metas</h1>
          <p>Indicadores e metas dos contratos de gestão</p>
          {ambiente === "teste" && <span className="ambiente">Ambiente de teste</span>}
        </div>
        <Campo rotulo="E-mail" id="email">
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Campo>
        <Campo rotulo="Senha" id="senha">
          <input id="senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
        </Campo>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <button className="botao primario" type="submit" disabled={enviando}>
          {enviando ? "Entrando…" : "Entrar"}
        </button>
        <p className="nota">Esqueceu a senha? Peça ao administrador uma nova senha temporária.</p>
      </form>
    </main>
  );
}
