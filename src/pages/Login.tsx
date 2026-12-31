import { useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { Aviso, Campo } from "../components/ui";
import { TelaAcesso } from "../components/Acesso";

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
    <TelaAcesso>
      <form className="formulario" onSubmit={entrar}>
        <h2>Entrar</h2>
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
    </TelaAcesso>
  );
}
