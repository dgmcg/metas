import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { problemaSenha } from "../lib/util";
import { Aviso, Campo, Carregando } from "../components/ui";
import { TelaAcesso } from "../components/Acesso";

export default function TrocarSenha() {
  const { carregando, sessao, perfil, recarregarPerfil, sair } = useSessao();
  const navegar = useNavigate();
  const [senha, setSenha] = useState("");
  const [repetir, setRepetir] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (carregando) return <Carregando />;
  if (!sessao) return <Navigate to="/entrar" replace />;
  const primeiroAcesso = perfil?.deve_trocar_senha !== false;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const p = problemaSenha(senha);
    if (p) return setErro(p);
    if (senha !== repetir) return setErro("As duas senhas não são iguais.");
    setEnviando(true);
    const { error } = await supabase.auth.updateUser({ password: senha });
    if (error) {
      setEnviando(false);
      return setErro(mensagemErro(error));
    }
    const r = await supabase.rpc("marcar_senha_trocada");
    setEnviando(false);
    if (r.error) return setErro(mensagemErro(r.error));
    await recarregarPerfil();
    navegar("/", { replace: true });
  }

  return (
    <TelaAcesso>
      <form className="formulario" onSubmit={salvar}>
        <span className="eyebrow">{primeiroAcesso ? "Primeiro acesso" : "Minha senha"}</span>
        <h2>{primeiroAcesso ? "Crie sua senha" : "Trocar minha senha"}</h2>
        <p className="nota">
          {primeiroAcesso
            ? `${perfil?.nome ? `${perfil.nome}, a` : "A"} senha que você recebeu é temporária. Escolha uma senha só sua.`
            : "Escolha uma senha nova."}{" "}
          Use pelo menos 10 caracteres, misturando letras e números.
        </p>
        <Campo rotulo="Nova senha" id="nova">
          <input id="nova" type="password" autoComplete="new-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
        </Campo>
        <Campo rotulo="Repita a nova senha" id="repetir">
          <input id="repetir" type="password" autoComplete="new-password" required value={repetir} onChange={(e) => setRepetir(e.target.value)} />
        </Campo>
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <button className="botao primario" type="submit" disabled={enviando}>
          {enviando ? "Salvando…" : primeiroAcesso ? "Salvar senha e entrar" : "Salvar nova senha"}
        </button>
        {primeiroAcesso ? (
          <button type="button" className="botao-link" onClick={() => void sair()}>Sair</button>
        ) : (
          <button type="button" className="botao-link" onClick={() => navegar("/")}>Voltar sem trocar</button>
        )}
      </form>
    </TelaAcesso>
  );
}
