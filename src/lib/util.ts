const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

/** "2026-08-01" → "agosto/2026" */
export function nomeCompetencia(iso: string): string {
  const [a, m] = iso.split("-").map(Number);
  return `${MESES[m - 1]}/${a}`;
}

/** "2026-09-21" → "21/09/2026 (segunda-feira)" */
export function dataPorExtenso(iso: string): string {
  const [a, m, d] = iso.split("-").map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${a} (${DIAS[dia]})`;
}

/** "2026-09-21" → "21/09/2026" */
export function dataCurta(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export function dataHora(iso: string): string {
  const dt = new Date(iso);
  return dt.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Lista de competências (primeiro dia de cada mês) dos últimos n meses até o mês atual. */
export function competenciasRecentes(n: number, hoje = new Date()): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth() - i, 1));
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

const MINIMO_SENHA = 10;

export function problemaSenha(s: string): string | null {
  if (s.length < MINIMO_SENHA) return `Use pelo menos ${MINIMO_SENHA} caracteres.`;
  if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return "Misture letras e números.";
  return null;
}

/** Senha temporária legível: sem caracteres que se confundem (0/O, 1/l). */
export function gerarSenhaTemporaria(): string {
  const letras = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ";
  const numeros = "23456789";
  const rnd = new Uint32Array(12);
  crypto.getRandomValues(rnd);
  let s = "";
  for (let i = 0; i < 12; i++) {
    const fonte = i % 4 === 3 ? numeros : letras;
    s += fonte[rnd[i] % fonte.length];
  }
  return s;
}
