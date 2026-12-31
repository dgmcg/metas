import type { ReactNode } from "react";
import { ambiente } from "../lib/supabase";

/** Moldura das telas de acesso (entrar, criar senha): topo azul com selo e faixa de Pernambuco. */
export function TelaAcesso({ children }: { children: ReactNode }) {
  return (
    <main className="tela-acesso">
      <div className="cartao-login">
        <div className="acesso-topo">
          <span className="selo-sistema" aria-hidden="true">SM</span>
          <div>
            <h1>Sistema de Metas</h1>
            <p>Indicadores e metas dos contratos de gestão</p>
          </div>
        </div>
        <div className="acesso-corpo">
          {ambiente === "teste" && <span className="ambiente">Ambiente de teste</span>}
          {children}
        </div>
      </div>
      <p className="acesso-rodape">DGMCG · Secretaria Estadual de Saúde · Governo de Pernambuco</p>
    </main>
  );
}
