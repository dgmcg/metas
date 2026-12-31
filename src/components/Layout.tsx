import { Link, NavLink } from "react-router-dom";
import { useState, type ReactNode } from "react";
import { useSessao } from "../lib/sessao";
import { ambiente } from "../lib/supabase";
import { AREAS, FASE_ATUAL, pode } from "../lib/areas";

/** Item do menu lateral com ícone (caracteres unicode, sem biblioteca externa, como no GGCCG). */
function Item({ to, ico, end, onClick, children }: { to: string; ico: string; end?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <NavLink to={to} end={end} onClick={onClick}>
      <span className="ico" aria-hidden="true">{ico}</span>
      <span>{children}</span>
    </NavLink>
  );
}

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
        <span className="selo-sistema" aria-hidden="true">SM</span>
        <div className="marca">
          <span className="marca-nome">Sistema de Metas</span>
          <span className="marca-org">Contratos de Gestão · DGMCG · SES-PE</span>
        </div>
        {ambiente !== "producao" && (
          <span className="ambiente" title="Dados deste ambiente são de teste">
            {ambiente === "teste" ? "Ambiente de teste" : "Local"}
          </span>
        )}
        <div className="usuario">
          <span className="usuario-nome">{perfil?.nome || perfil?.email}</span>
          <Link className="botao-topo secundario" to="/trocar-senha">Minha senha</Link>
          <button className="botao-topo" onClick={() => void sair()}>
            Sair
          </button>
        </div>
      </header>

      <nav className={`lateral ${menuAberto ? "aberta" : ""}`} aria-label="Navegação principal">
        <Item to="/" end ico="⌂" onClick={fechar}>Início</Item>
        <div className="lateral-grupo">Base</div>
        <Item to="/cadastros" ico="▤" onClick={fechar}>Cadastros</Item>
        <Item to="/calendario" ico="◷" onClick={fechar}>Calendário de prazos</Item>
        <Item to="/modelagem" ico="◈" onClick={fechar}>Catálogo de indicadores</Item>
        <Item to="/acervo" ico="▣" onClick={fechar}>Acervo contratual</Item>

        {(futuras.length > 0 || pode(acessos, "fiscalizacao") || pode(acessos, "monitoramento") || pode(acessos, "descontos")) && <div className="lateral-grupo">Áreas</div>}
        {pode(acessos, "fiscalizacao") && <Item to="/fiscalizacao" ico="☑" onClick={fechar}>Fiscalização CTAI</Item>}
        {pode(acessos, "monitoramento") && <Item to="/monitoramento" ico="▦" onClick={fechar}>Monitoramento</Item>}
        {pode(acessos, "descontos") && <Item to="/descontos" ico="%" onClick={fechar}>Descontos</Item>}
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
            <Item to="/admin/usuarios" ico="☺" onClick={fechar}>Usuários e acessos</Item>
            <Item to="/admin/auditoria" ico="≡" onClick={fechar}>Auditoria</Item>
          </>
        )}
        <div className="lateral-rodape">Governo de Pernambuco<br />Secretaria Estadual de Saúde</div>
      </nav>

      <main className="conteudo">{children}</main>
    </div>
  );
}
