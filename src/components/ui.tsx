import type { ReactNode } from "react";

export function Carregando({ texto = "Carregando…" }: { texto?: string }) {
  return (
    <div className="carregando" role="status">
      <span className="pulso" aria-hidden="true" />
      {texto}
    </div>
  );
}

export function Aviso({
  tipo = "info",
  titulo,
  children,
}: {
  tipo?: "info" | "ok" | "alerta" | "erro";
  titulo?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`aviso aviso-${tipo}`} role={tipo === "erro" ? "alert" : "status"}>
      {titulo && <strong>{titulo}</strong>}
      {children && <div>{children}</div>}
    </div>
  );
}

export function Cabecalho({ titulo, sub, children }: { titulo: string; sub?: string; children?: ReactNode }) {
  return (
    <header className="cab-pagina">
      <div>
        <h1>{titulo}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="cab-acoes">{children}</div>}
    </header>
  );
}

export function Campo({
  rotulo,
  id,
  ajuda,
  children,
}: {
  rotulo: string;
  id: string;
  ajuda?: string;
  children: ReactNode;
}) {
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      {children}
      {ajuda && <small>{ajuda}</small>}
    </div>
  );
}

export function Selo({ tipo, children }: { tipo: "ok" | "alerta" | "erro" | "neutro" | "info"; children: ReactNode }) {
  return <span className={`selo selo-${tipo}`}>{children}</span>;
}
