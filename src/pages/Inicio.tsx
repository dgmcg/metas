import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { AREAS, FASE_ATUAL, ROTA_AREA, pode } from "../lib/areas";
import { dataPorExtenso, nomeCompetencia } from "../lib/util";
import { Cabecalho, Selo } from "../components/ui";

export default function Inicio() {
  const { perfil } = useSessao();
  const acessos = perfil?.acessos ?? {};
  const [prazo, setPrazo] = useState<{ competencia: string; data: string } | null>(null);

  useEffect(() => {
    // Competência em aberto: o mês anterior ao atual.
    const hoje = new Date();
    const comp = new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth() - 1, 1)).toISOString().slice(0, 10);
    supabase.rpc("prazo_relatorio", { p_competencia: comp }).then(({ data }) => {
      if (data) setPrazo({ competencia: comp, data: data as string });
    });
  }, []);

  const semNenhuma = Object.keys(acessos).length === 0;

  return (
    <>
      <Cabecalho titulo={`Olá${perfil?.nome ? `, ${perfil.nome.split(" ")[0]}` : ""}`} sub="Visão geral das suas áreas no sistema." />

      {semNenhuma && (
        <div className="aviso aviso-alerta">
          <strong>Seu login ainda não tem áreas liberadas.</strong>
          <div>Peça ao administrador para definir seu acesso.</div>
        </div>
      )}

      {prazo && (
        <section className="faixa-prazo">
          <span className="eyebrow">Próximo prazo de relatório</span>
          <p>
            Competência <strong>{nomeCompetencia(prazo.competencia)}</strong>: entrega até{" "}
            <strong>{dataPorExtenso(prazo.data)}</strong>.
          </p>
          <Link to="/calendario">Ver calendário</Link>
        </section>
      )}

      <section className="grade-areas">
        {AREAS.map((a) => {
          const nivel = acessos[a.id];
          const disponivel = a.fase <= FASE_ATUAL;
          return (
            <article key={a.id} className={`cartao-area ${nivel ? "" : "sem-acesso"}`}>
              <div className="cartao-area-topo">
                <h2>{a.nome}</h2>
                {nivel ? (
                  <Selo tipo={nivel === "edicao" ? "ok" : "info"}>{nivel === "edicao" ? "Edição" : "Consulta"}</Selo>
                ) : (
                  <Selo tipo="neutro">Sem acesso</Selo>
                )}
              </div>
              <p>{a.descricao}</p>
              {disponivel && pode(acessos, a.id) ? (
                <Link to={ROTA_AREA[a.id] ?? "/"}>Abrir</Link>
              ) : (
                <span className="nota">{disponivel ? "" : `Em construção · Fase ${a.fase}`}</span>
              )}
            </article>
          );
        })}
      </section>
    </>
  );
}
