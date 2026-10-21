// =====================================================================
// Sistema de Metas · Função de servidor "admin-usuarios"
//
// Faz o que a tela não pode fazer sozinha, porque exige a chave secreta:
//   criar       → cria o login com senha temporária
//   redefinir   → define nova senha temporária
//   bloquear    → impede o login de um usuário desativado
//   desbloquear → libera de novo
//
// Só aceita chamadas de um usuário logado com edição na área Admin.
// A chave secreta fica no Supabase (variável de ambiente), nunca no GitHub.
//
// Como publicar: Supabase > Edge Functions > Deploy a new function > Via Editor,
// nome "admin-usuarios", colar este arquivo, Deploy. Em Details, desligar
// "Verify JWT" (a verificação é feita aqui dentro, linha a linha).
// =====================================================================
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function resposta(status: number, corpo: Record<string, unknown>) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function chaveSecreta(): string {
  const legado = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legado) return legado;
  const novas = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (novas) {
    try {
      const obj = JSON.parse(novas);
      const primeira = Object.values(obj)[0];
      if (typeof primeira === "string") return primeira;
    } catch (_) { /* segue para o erro */ }
  }
  throw new Error("Chave secreta do projeto não encontrada nas variáveis da função.");
}

const SENHA_MINIMA = 10;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resposta(405, { erro: "Use POST." });

  let admin: SupabaseClient;
  try {
    admin = createClient(Deno.env.get("SUPABASE_URL")!, chaveSecreta(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (e) {
    return resposta(500, { erro: (e as Error).message });
  }

  // 1. Quem está chamando?
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return resposta(401, { erro: "Faça login para usar esta função." });
  const { data: quem, error: erroQuem } = await admin.auth.getUser(token);
  if (erroQuem || !quem?.user) return resposta(401, { erro: "Sessão inválida ou expirada. Entre de novo." });
  const chamador = quem.user.id;

  // 2. É administrador ativo com edição?
  const { data: permissao } = await admin
    .from("acessos")
    .select("nivel, usuarios!inner(ativo)")
    .eq("usuario_id", chamador)
    .eq("area", "admin")
    .eq("nivel", "edicao")
    .eq("usuarios.ativo", true)
    .maybeSingle();
  if (!permissao) return resposta(403, { erro: "Apenas administradores podem gerenciar logins." });

  // 3. O que foi pedido?
  let pedido: Record<string, unknown>;
  try {
    pedido = await req.json();
  } catch (_) {
    return resposta(400, { erro: "Pedido inválido." });
  }
  const acao = String(pedido.acao ?? "");

  async function registrar(operacao: string, registro: string, detalhes: Record<string, unknown>) {
    await admin.from("auditoria").insert({
      usuario_id: chamador,
      papel: "admin-usuarios",
      tabela: "auth.users",
      operacao,
      registro_id: registro,
      depois: detalhes,
    });
  }

  if (acao === "criar") {
    const email = String(pedido.email ?? "").trim().toLowerCase();
    const nome = String(pedido.nome ?? "").trim();
    const matricula = String(pedido.matricula ?? "").trim();
    const senha = String(pedido.senha ?? "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return resposta(400, { erro: "E-mail inválido." });
    if (!nome) return resposta(400, { erro: "Informe o nome." });
    if (senha.length < SENHA_MINIMA) {
      return resposta(400, { erro: `A senha temporária precisa ter pelo menos ${SENHA_MINIMA} caracteres.` });
    }
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true,
      user_metadata: { nome, matricula },
    });
    if (error) {
      const msg = /already/i.test(error.message) ? "Já existe um login com este e-mail." : error.message;
      return resposta(400, { erro: msg });
    }
    await registrar("CRIAR_LOGIN", data.user.id, { email, nome, matricula });
    return resposta(200, { ok: true, usuario_id: data.user.id });
  }

  if (acao === "redefinir") {
    const id = String(pedido.usuario_id ?? "");
    const senha = String(pedido.senha ?? "");
    if (senha.length < SENHA_MINIMA) {
      return resposta(400, { erro: `A senha temporária precisa ter pelo menos ${SENHA_MINIMA} caracteres.` });
    }
    const { error } = await admin.auth.admin.updateUserById(id, { password: senha });
    if (error) return resposta(400, { erro: error.message });
    await admin.from("usuarios").update({ deve_trocar_senha: true }).eq("id", id);
    await registrar("REDEFINIR_SENHA", id, {});
    return resposta(200, { ok: true });
  }

  if (acao === "bloquear" || acao === "desbloquear") {
    const id = String(pedido.usuario_id ?? "");
    if (id === chamador && acao === "bloquear") {
      return resposta(400, { erro: "Você não pode bloquear o próprio login." });
    }
    const { error } = await admin.auth.admin.updateUserById(id, {
      ban_duration: acao === "bloquear" ? "876000h" : "none",
    });
    if (error) return resposta(400, { erro: error.message });
    await registrar(acao === "bloquear" ? "BLOQUEAR_LOGIN" : "DESBLOQUEAR_LOGIN", id, {});
    return resposta(200, { ok: true });
  }

  return resposta(400, { erro: "Ação desconhecida." });
});
