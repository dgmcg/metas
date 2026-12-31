import { NavLink } from "react-router-dom";
import { useState, type ReactNode } from "react";
import { useSessao } from "../lib/sessao";
import { ambiente } from "../lib/supabase";
import { AREAS, FASE_ATUAL, pode } from "../lib/areas";

export default function Layout({ children }: { children: ReactNode }) {
  const { perfil, sair } = useSessao();
  const [menuAberto, setMenuAberto] = useState(false);
  const acessos = perfil?.acessos ?? {};
  const fechar = () => setMenuAberto(false);
  const futuras = AREAS.filter((a) => a.id !== "admin" && a.fase > FASE_ATUAL && pode(acessos, a.id));

  return (
    <div className="moldura">
      <header className="topo">
        <button
          className="botao-menu"
          aria-label="Abrir menu"
          aria-expanded={menuAberto}
          onClick={() => setMenuAberto((v) => !v)}
        >
          ☰
        </button>
        <div className="marca">
          <span className="marca-nome">Sistema de Metas</span>
          <span className="marca-org">DGMCG · SES-PE</span>
        </div>
        {ambiente !== "producao" && (
          <span className="ambiente" title="Dados deste ambiente são de teste">
            {ambiente === "teste" ? "Ambiente de teste" : "Local"}
          </span>
        )}
        <div className="usuario">
          <span className="usuario-nome">{perfil?.nome || perfil?.email}</span>
          <button className="botao-link" onClick={() => void sair()}>
            Sair
          </button>
        </div>
      </header>

      <nav className={`lateral ${menuAberto ? "aberta" : ""}`} aria-label="Navegação principal">
        <NavLink to="/" end onClick={fechar}>Início</NavLink>
        <div className="lateral-grupo">Base</div>
        <NavLink to="/cadastros" onClick={fechar}>Cadastros</NavLink>
        <NavLink to="/calendario" onClick={fechar}>Calendário de prazos</NavLink>
        <NavLink to="/modelagem" onClick={fechar}>Catálogo de indicadores</NavLink>
        <NavLink to="/acervo" onClick={fechar}>Acervo contratual</NavLink>

        {(futuras.length > 0 || pode(acessos, "fiscalizacao") || pode(acessos, "monitoramento") || pode(acessos, "descontos")) && <div className="lateral-grupo">Áreas</div>}
        {pode(acessos, "fiscalizacao") && <NavLink to="/fiscalizacao" onClick={fechar}>Fiscalização CTAI</NavLink>}
        {pode(acessos, "monitoramento") && <NavLink to="/monitoramento" onClick={fechar}>Monitoramento</NavLink>}
        {pode(acessos, "descontos") && <NavLink to="/descontos" onClick={fechar}>Descontos</NavLink>}
        {futuras.map((a) =>
          pode(acessos, a.id) ? (
            <span key={a.id} className="lateral-futura" title={`Chega na Fase ${a.fase}`}>
              {a.nome} <em>Fase {a.fase}</em>
            </span>
          ) : null,
        )}

        {pode(acessos, "admin") && (
          <>
            <div className="lateral-grupo">Administração</div>
            <NavLink to="/admin/usuarios" onClick={fechar}>Usuários e acessos</NavLink>
            <NavLink to="/admin/auditoria" onClick={fechar}>Auditoria</NavLink>
          </>
        )}
      </nav>

      <main className="conteudo">{children}</main>
    </div>
  );
}
