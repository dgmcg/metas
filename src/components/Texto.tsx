import type { ReactNode } from "react";

/**
 * Mostra texto das fichas: linhas que começam com "- " viram tópicos;
 * as demais, parágrafos. Linhas terminadas em ":" ficam em destaque (subtítulos).
 */
export default function Texto({ valor, vazio = "—" }: { valor: string | null | undefined; vazio?: string }) {
  const linhas = (valor ?? "").split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "");
  if (linhas.length === 0) return <span className="nota">{vazio}</span>;
  const blocos: ReactNode[] = [];
  let lista: string[] = [];
  const fecharLista = () => {
    if (lista.length) {
      blocos.push(
        <ul key={`l${blocos.length}`}>
          {lista.map((t, i) => <li key={i}>{t}</li>)}
        </ul>,
      );
      lista = [];
    }
  };
  for (const l of linhas) {
    if (/^-\s+/.test(l)) {
      lista.push(l.replace(/^-\s+/, ""));
      continue;
    }
    fecharLista();
    const titulo = /:$/.test(l) && l.length < 90;
    blocos.push(titulo ? <p key={`p${blocos.length}`} className="texto-sub">{l}</p> : <p key={`p${blocos.length}`}>{l}</p>);
  }
  fecharLista();
  return <div className="texto-ficha">{blocos}</div>;
}
