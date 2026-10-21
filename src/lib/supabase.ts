import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Estes dois valores são públicos por natureza (vão no navegador de qualquer forma).
// Quem protege os dados são as regras de segurança (RLS) dentro do banco.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const chave = import.meta.env.VITE_SUPABASE_KEY as string | undefined;

export const configurado = Boolean(url && chave);

export const supabase: SupabaseClient = configurado
  ? createClient(url!, chave!, { auth: { persistSession: true, autoRefreshToken: true } })
  : (null as unknown as SupabaseClient);

export const ambiente: "teste" | "producao" | "local" =
  (import.meta.env.VITE_AMBIENTE as "teste" | "producao" | undefined) ?? "local";

/** Traduz mensagens técnicas do banco para algo que a pessoa entenda. */
export function mensagemErro(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (/row-level security|permission denied|insufficient/i.test(msg)) {
    return "Você não tem permissão para esta ação. Fale com o administrador.";
  }
  if (/duplicate key|already exists|unique/i.test(msg)) return "Já existe um registro com esses dados.";
  if (/Invalid login credentials/i.test(msg)) return "E-mail ou senha incorretos.";
  if (/administrador ativo/i.test(msg)) return "O sistema precisa de pelo menos um administrador ativo.";
  if (/Failed to fetch|NetworkError/i.test(msg)) return "Sem conexão com o servidor. Verifique a internet e tente de novo.";
  return msg;
}
