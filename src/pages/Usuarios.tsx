import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { AREAS, nomeArea, pode, type Acessos, type Area, type Nivel } from "../lib/areas";
import { gerarSenhaTemporaria, problemaSenha } from "../lib/util";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";
import { FUNCOES, type Funcao } from "../lib/fichas";

interface Usuario {
  id: string;
  nome: string;
  email: string;
  matricula: string | null;
  ativo: boolean;
  deve_trocar_senha: boolean;
  acessos: Acessos;
  funcoes: Funcao[];
}

async function chamarFuncao(corpo: Record<string, unknown>): Promise<{ usuario_id?: string }> {
  const { data, error } = await supabase.functions.invoke("admin-usuarios", { body: corpo });
  if (error) {
    let msg = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const j = await ctx.json();
        if (j?.erro) msg = j.erro;
      } catch {
        /* mantém a mensagem original */
      }
    }
    if (/Failed to send|fetch/i.test(msg)) {
      msg = "A função admin-usuarios não respondeu. Confira se ela foi publicada no Supabase (Edge Functions).";
    }
    throw new Error(msg);
  }
  return (data ?? {}) as { usuario_id?: string };
}

function MatrizAcesso({
  valor,
  onChange,
  desabilitado,
  prefixo,
}: {
  valor: Acessos;
  onChange: (a: Acessos) => void;
  desabilitado?: boolean;
  prefixo: string;
}) {
  function definir(area: Area, nivel: Nivel | "") {
    const novo = { ...valor };
    if (nivel === "") delete novo[area];
    else novo[area] = nivel;
    onChange(novo);
  }
  return (
    <div className="tabela-rolagem">
      <table className="matriz">
        <thead>
          <tr>
            <th>Área</th>
            <th>Sem acesso</th>
            <th>Consulta</th>
            <th>Edição</th>
          </tr>
        </thead>
        <tbody>
          {AREAS.map((a) => (
            <tr key={a.id}>
              <th scope="row">{a.nome}</th>
              {(["", "consulta", "edicao"] as const).map((n) => (
                <td key={n || "nenhum"}>
                  <input
                    type="radio"
                    id={`${prefixo}-${a.id}-${n || "nenhum"}`}
                    name={`${prefixo}-${a.id}`}
                    aria-label={`${a.nome}: ${n === "" ? "sem acesso" : n === "consulta" ? "consulta" : "edição"}`}
                    checked={(valor[a.id] ?? "") === n}
                    disabled={desabilitado}
                    onChange={() => definir(a.id, n)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function resumoAcessos(a: Acessos): string {
  const itens = Object.entries(a);
  if (itens.length === 0) return "Sem áreas";
  return itens.map(([k, v]) => `${nomeArea(k)} (${v === "edicao" ? "edição" : "consulta"})`).join(", ");
}

function CredenciaisGeradas({ email, senha, onFechar }: { email: string; senha: string; onFechar: () => void }) {
  const [copiado, setCopiado] = useState(false);
  const texto = `Sistema de Metas · DGMCG\nE-mail: ${email}\nSenha temporária: ${senha}\nNo primeiro acesso o sistema pede uma nova senha.`;
  return (
    <div className="aviso aviso-ok">
      <strong>Login pronto. Entregue estes dados por canal seguro:</strong>
      <pre className="credenciais">{texto}</pre>
      <div className="linha-botoes">
        <button
          className="botao"
          onClick={() => {
            navigator.clipboard.writeText(texto).then(
              () => setCopiado(true),
              () => setCopiado(false),
            );
          }}
        >
          {copiado ? "Copiado" : "Copiar"}
        </button>
        <button className="botao-link" onClick={onFechar}>
          Fechar
        </button>
      </div>
      <small>A senha não fica guardada em lugar nenhum do sistema. Depois de fechar, só gerando outra.</small>
    </div>
  );
}

export default function Usuarios() {
  const { perfil, recarregarPerfil } = useSessao();
  const podeEditar = pode(perfil?.acessos ?? {}, "admin", "edicao");
  const [lista, setLista] = useState<Usuario[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [busca, setBusca] = useState("");

  const carregar = useCallback(async () => {
    setErro(null);
    const [u, a, f] = await Promise.all([
      supabase.from("usuarios").select("id, nome, email, matricula, ativo, deve_trocar_senha").order("nome"),
      supabase.from("acessos").select("usuario_id, area, nivel"),
      supabase.from("funcoes_aprovacao").select("usuario_id, funcao"),
    ]);
    if (u.error || a.error || f.error) {
      setErro(mensagemErro(u.error ?? a.error ?? f.error));
      return;
    }
    const funcoes: Record<string, Funcao[]> = {};
    for (const r of f.data ?? []) (funcoes[r.usuario_id] ??= []).push(r.funcao as Funcao);
    const mapa: Record<string, Acessos> = {};
    for (const r of a.data ?? []) {
      (mapa[r.usuario_id] ??= {})[r.area as Area] = r.nivel as Nivel;
    }
    setLista((u.data ?? []).map((x) => ({ ...x, acessos: mapa[x.id] ?? {}, funcoes: funcoes[x.id] ?? [] })));
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const filtrada = useMemo(() => {
    const t = busca.trim().toLowerCase();
    if (!lista) return [];
    if (!t) return lista;
    return lista.filter((u) => `${u.nome} ${u.email} ${u.matricula ?? ""}`.toLowerCase().includes(t));
  }, [lista, busca]);

  const atual = lista?.find((u) => u.id === selecionado) ?? null;

  return (
    <>
      <Cabecalho titulo="Usuários e acessos" sub="Cada pessoa recebe, área por área, sem acesso, consulta ou edição.">
        {podeEditar && (
          <button
            className="botao primario"
            onClick={() => {
              setNovo(true);
              setSelecionado(null);
            }}
          >
            Novo usuário
          </button>
        )}
      </Cabecalho>

      {!podeEditar && <Aviso tipo="info">Você tem consulta nesta área: pode ver, mas não alterar.</Aviso>}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <div className="duas-colunas">
        <section className="painel">
          <Campo rotulo="Buscar" id="busca-usuario">
            <input id="busca-usuario" type="search" placeholder="Nome, e-mail ou matrícula" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </Campo>
          {!lista ? (
            <Carregando />
          ) : (
            <ul className="lista-selecao">
              {filtrada.map((u) => (
                <li key={u.id}>
                  <button
                    className={u.id === selecionado ? "ativo" : ""}
                    onClick={() => {
                      setSelecionado(u.id);
                      setNovo(false);
                    }}
                  >
                    <span className="lista-titulo">
                      {u.nome || "(sem nome)"}
                      {!u.ativo && <Selo tipo="erro">Inativo</Selo>}
                      {u.ativo && u.deve_trocar_senha && <Selo tipo="alerta">1º acesso pendente</Selo>}
                    </span>
                    <span className="lista-sub">{u.email}</span>
                    <span className="lista-sub">{resumoAcessos(u.acessos)}</span>
                    {u.funcoes.length > 0 && <span className="lista-sub">Aprova fichas: {u.funcoes.map((x) => FUNCOES[x]).join(" e ")}</span>}
                  </button>
                </li>
              ))}
              {filtrada.length === 0 && <li className="nota">Nenhum usuário encontrado.</li>}
            </ul>
          )}
        </section>

        <section className="painel">
          {novo && podeEditar && (
            <NovoUsuario
              onCriado={async (id) => {
                await carregar();
                setSelecionado(id);
              }}
              onCancelar={() => setNovo(false)}
            />
          )}
          {!novo && atual && (
            <EditarUsuario
              key={atual.id}
              usuario={atual}
              podeEditar={podeEditar}
              ehVoce={atual.id === perfil?.id}
              onSalvo={async () => {
                await carregar();
                if (atual.id === perfil?.id) await recarregarPerfil();
              }}
            />
          )}
          {!novo && !atual && <p className="nota">Escolha um usuário na lista para ver ou alterar os acessos.</p>}
        </section>
      </div>
    </>
  );
}

function NovoUsuario({ onCriado, onCancelar }: { onCriado: (id: string) => Promise<void>; onCancelar: () => void }) {
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [matricula, setMatricula] = useState("");
  const [senha, setSenha] = useState(gerarSenhaTemporaria());
  const [acessos, setAcessos] = useState<Acessos>({});
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [pronto, setPronto] = useState<{ email: string; senha: string } | null>(null);

  async function criar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const p = problemaSenha(senha);
    if (p) return setErro(`Senha temporária: ${p}`);
    setEnviando(true);
    try {
      const { usuario_id } = await chamarFuncao({ acao: "criar", nome, email, matricula, senha });
      if (!usuario_id) throw new Error("A função não devolveu o código do usuário.");
      const linhas = Object.entries(acessos).map(([area, nivel]) => ({ usuario_id, area, nivel }));
      if (linhas.length) {
        const r = await supabase.from("acessos").insert(linhas);
        if (r.error) throw r.error;
      }
      setPronto({ email: email.trim().toLowerCase(), senha });
      await onCriado(usuario_id);
    } catch (err) {
      setErro(mensagemErro(err));
    } finally {
      setEnviando(false);
    }
  }

  if (pronto) {
    return <CredenciaisGeradas email={pronto.email} senha={pronto.senha} onFechar={onCancelar} />;
  }

  return (
    <form className="formulario" onSubmit={criar}>
      <h2>Novo usuário</h2>
      <Campo rotulo="Nome completo" id="novo-nome">
        <input id="novo-nome" required value={nome} onChange={(e) => setNome(e.target.value)} />
      </Campo>
      <Campo rotulo="E-mail" id="novo-email">
        <input id="novo-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Campo>
      <Campo rotulo="Matrícula" id="novo-matricula">
        <input id="novo-matricula" value={matricula} onChange={(e) => setMatricula(e.target.value)} />
      </Campo>
      <Campo rotulo="Senha temporária" id="novo-senha" ajuda="A pessoa troca no primeiro acesso.">
        <div className="linha-botoes">
          <input id="novo-senha" className="mono" value={senha} onChange={(e) => setSenha(e.target.value)} />
          <button type="button" className="botao" onClick={() => setSenha(gerarSenhaTemporaria())}>
            Gerar outra
          </button>
        </div>
      </Campo>
      <h3>Acessos</h3>
      <MatrizAcesso valor={acessos} onChange={setAcessos} prefixo="novo" />
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <div className="linha-botoes">
        <button className="botao primario" type="submit" disabled={enviando}>
          {enviando ? "Criando…" : "Criar login"}
        </button>
        <button type="button" className="botao-link" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function EditarUsuario({
  usuario,
  podeEditar,
  ehVoce,
  onSalvo,
}: {
  usuario: Usuario;
  podeEditar: boolean;
  ehVoce: boolean;
  onSalvo: () => Promise<void>;
}) {
  const [nome, setNome] = useState(usuario.nome);
  const [matricula, setMatricula] = useState(usuario.matricula ?? "");
  const [acessos, setAcessos] = useState<Acessos>(usuario.acessos);
  const [funcoes, setFuncoes] = useState<Funcao[]>(usuario.funcoes);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [novaSenha, setNovaSenha] = useState<string | null>(null);

  const mudou =
    nome !== usuario.nome ||
    matricula !== (usuario.matricula ?? "") ||
    JSON.stringify(acessos) !== JSON.stringify(usuario.acessos) ||
    [...funcoes].sort().join() !== [...usuario.funcoes].sort().join();

  async function executar(fn: () => Promise<void>, sucesso: string) {
    setErro(null);
    setOk(null);
    setOcupado(true);
    try {
      await fn();
      setOk(sucesso);
      await onSalvo();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setOcupado(false);
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    await executar(async () => {
      if (nome !== usuario.nome || matricula !== (usuario.matricula ?? "")) {
        const r = await supabase.from("usuarios").update({ nome, matricula: matricula || null }).eq("id", usuario.id);
        if (r.error) throw r.error;
      }
      const remover = AREAS.filter((a) => usuario.acessos[a.id] && !acessos[a.id]).map((a) => a.id);
      const gravar = AREAS.filter((a) => acessos[a.id] && acessos[a.id] !== usuario.acessos[a.id]).map((a) => ({
        usuario_id: usuario.id,
        area: a.id,
        nivel: acessos[a.id],
      }));
      if (gravar.length) {
        const r = await supabase.from("acessos").upsert(gravar, { onConflict: "usuario_id,area" });
        if (r.error) throw r.error;
      }
      if (remover.length) {
        const r = await supabase.from("acessos").delete().eq("usuario_id", usuario.id).in("area", remover);
        if (r.error) throw r.error;
      }
      const tirar = usuario.funcoes.filter((x) => !funcoes.includes(x));
      const dar = funcoes.filter((x) => !usuario.funcoes.includes(x));
      if (tirar.length) {
        const r = await supabase.from("funcoes_aprovacao").delete().eq("usuario_id", usuario.id).in("funcao", tirar);
        if (r.error) throw r.error;
      }
      if (dar.length) {
        const r = await supabase.from("funcoes_aprovacao").insert(dar.map((x) => ({ usuario_id: usuario.id, funcao: x })));
        if (r.error) throw r.error;
      }
    }, "Alterações salvas.");
  }

  async function alternarAtivo() {
    const ativar = !usuario.ativo;
    await executar(async () => {
      const r = await supabase.from("usuarios").update({ ativo: ativar }).eq("id", usuario.id);
      if (r.error) throw r.error;
      await chamarFuncao({ acao: ativar ? "desbloquear" : "bloquear", usuario_id: usuario.id });
    }, ativar ? "Usuário reativado." : "Usuário desativado: não consegue mais entrar nem ler dados.");
  }

  async function redefinirSenha() {
    const senha = gerarSenhaTemporaria();
    await executar(async () => {
      await chamarFuncao({ acao: "redefinir", usuario_id: usuario.id, senha });
      setNovaSenha(senha);
    }, "Nova senha temporária gerada.");
  }

  return (
    <form className="formulario" onSubmit={salvar}>
      <div className="cab-form">
        <h2>{usuario.nome || usuario.email}</h2>
        {usuario.ativo ? <Selo tipo="ok">Ativo</Selo> : <Selo tipo="erro">Inativo</Selo>}
        {ehVoce && <Selo tipo="info">Você</Selo>}
      </div>
      <p className="nota">{usuario.email}</p>

      {novaSenha && <CredenciaisGeradas email={usuario.email} senha={novaSenha} onFechar={() => setNovaSenha(null)} />}

      <Campo rotulo="Nome completo" id="ed-nome">
        <input id="ed-nome" value={nome} disabled={!podeEditar} onChange={(e) => setNome(e.target.value)} />
      </Campo>
      <Campo rotulo="Matrícula" id="ed-matricula">
        <input id="ed-matricula" value={matricula} disabled={!podeEditar} onChange={(e) => setMatricula(e.target.value)} />
      </Campo>

      <h3>Acessos</h3>
      <MatrizAcesso valor={acessos} onChange={setAcessos} desabilitado={!podeEditar} prefixo={`ed-${usuario.id}`} />

      <h3>Aprovação de fichas técnicas</h3>
      <p className="nota">Toda ficha precisa da aprovação das duas funções, por pessoas diferentes.</p>
      <div className="lista-checks">
        {(Object.keys(FUNCOES) as Funcao[]).map((f) => (
          <label key={f} className="check">
            <input
              type="checkbox"
              disabled={!podeEditar}
              checked={funcoes.includes(f)}
              onChange={(e) => setFuncoes((xs) => (e.target.checked ? [...xs, f] : xs.filter((x) => x !== f)))}
            />
            {FUNCOES[f]}
          </label>
        ))}
      </div>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}

      {podeEditar && (
        <div className="linha-botoes">
          <button className="botao primario" type="submit" disabled={!mudou || ocupado}>
            Salvar alterações
          </button>
          <button type="button" className="botao" disabled={ocupado} onClick={() => void redefinirSenha()}>
            Gerar nova senha temporária
          </button>
          {!ehVoce && (
            <button type="button" className={`botao ${usuario.ativo ? "perigo" : ""}`} disabled={ocupado} onClick={() => void alternarAtivo()}>
              {usuario.ativo ? "Desativar usuário" : "Reativar usuário"}
            </button>
          )}
        </div>
      )}
    </form>
  );
}
