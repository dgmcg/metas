import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Acessos } from "./areas";
import type { Funcao } from "./fichas";

export interface Perfil {
  id: string;
  nome: string;
  email: string;
  matricula: string | null;
  ativo: boolean;
  deve_trocar_senha: boolean;
  acessos: Acessos;
  /** Funções de aprovação de fichas técnicas (Fase 2). */
  funcoes?: Funcao[];
}

interface Contexto {
  carregando: boolean;
  sessao: Session | null;
  perfil: Perfil | null;
  recarregarPerfil: () => Promise<void>;
  sair: () => Promise<void>;
}

const Ctx = createContext<Contexto | null>(null);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [carregando, setCarregando] = useState(true);
  const [sessao, setSessao] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);

  const recarregarPerfil = useCallback(async () => {
    const { data, error } = await supabase.rpc("meu_perfil");
    if (error) {
      setPerfil(null);
      return;
    }
    setPerfil((data as Perfil | null) ?? null);
  }, []);

  useEffect(() => {
    let vivo = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!vivo) return;
      setSessao(data.session);
      if (data.session) await recarregarPerfil();
      setCarregando(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_evento, s) => {
      setSessao(s);
      if (s) {
        // fora do callback para não travar o cliente de autenticação
        setTimeout(() => { void recarregarPerfil(); }, 0);
      } else {
        setPerfil(null);
      }
    });
    return () => {
      vivo = false;
      sub.subscription.unsubscribe();
    };
  }, [recarregarPerfil]);

  const sair = useCallback(async () => {
    await supabase.auth.signOut();
    setPerfil(null);
  }, []);

  return (
    <Ctx.Provider value={{ carregando, sessao, perfil, recarregarPerfil, sair }}>
      {children}
    </Ctx.Provider>
  );
}

export function useSessao(): Contexto {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSessao fora do ProvedorSessao");
  return c;
}
