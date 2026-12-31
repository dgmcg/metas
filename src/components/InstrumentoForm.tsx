import { useState, type FormEvent } from "react";
import { supabase, mensagemErro } from "../lib/supabase";
import { TIPOS_INSTRUMENTO, type Instrumento, type Sugestao, type TipoInstrumento } from "../lib/acervo";
import { lerNumero, numeroBr } from "../lib/fichas";
import { Aviso, Campo } from "./ui";

interface Leitura {
  nome: string;
  paginas: number;
  hash: string;
  texto: string;
  sugestao: Sugestao;
  paginasSemTexto: number;
}

/** Cadastro e edição de um instrumento do acervo, com leitura do PDF no navegador. */
export default function InstrumentoForm({
  contratoId,
  contratoNumero,
  existente,
  onSalvo,
  onCancelar,
}: {
  contratoId: string;
  contratoNumero: string;
  existente?: Instrumento | null;
  onSalvo: (id: string) => Promise<void>;
  onCancelar: () => void;
}) {
  const [tipo, setTipo] = useState<TipoInstrumento>(existente?.tipo ?? "termo_aditivo");
  const [numero, setNumero] = useState(existente?.numero ?? "");
  const [assinatura, setAssinatura] = useState(existente?.data_assinatura ?? "");
  const [publicacao, setPublicacao] = useState(existente?.data_publicacao ?? "");
  const [inicio, setInicio] = useState(existente?.vigencia_inicio ?? "");
  const [fim, setFim] = useState(existente?.vigencia_fim ?? "");
  const [valor, setValor] = useState(existente?.valor != null ? numeroBr(existente.valor) : "");
  const [objeto, setObjeto] = useState(existente?.objeto ?? "");
  const [processo, setProcesso] = useState(existente?.processo_sei ?? "");
  const [documento, setDocumento] = useState(existente?.documento_sei ?? "");
  const [link, setLink] = useState(existente?.link_documento ?? "");
  const [alteraMetas, setAlteraMetas] = useState(existente?.altera_metas ?? false);
  const [leitura, setLeitura] = useState<Leitura | null>(null);
  const [lendo, setLendo] = useState<string | null>(null);
  const [duplicado, setDuplicado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function escolherPdf(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro(null);
    setDuplicado(null);
    setLendo("Abrindo o PDF…");
    try {
      const { lerPdf } = await import("../lib/pdf");
      const r = await lerPdf(arquivo, (f, t) => setLendo(`Lendo página ${f} de ${t}…`));
      setLeitura(r);
      // preenche só o que está vazio
      const s = r.sugestao;
      if (s.tipo && !existente) setTipo(s.tipo);
      if (s.numero && !numero) setNumero(s.numero);
      if (s.vigencia_inicio && !inicio) setInicio(s.vigencia_inicio);
      if (s.objeto && !objeto) setObjeto(s.objeto);
      if (s.processo_sei && !processo) setProcesso(s.processo_sei);
      if (s.documento_sei && !documento) setDocumento(s.documento_sei);
      const d = await supabase.from("instrumentos").select("id, contrato_id, tipo, numero").eq("arquivo_hash", r.hash).neq("id", existente?.id ?? "00000000-0000-0000-0000-000000000000");
      if (!d.error && d.data && d.data.length) setDuplicado("Este mesmo arquivo (mesma impressão digital) já está cadastrado no acervo.");
    } catch (e) {
      setErro(`Não foi possível ler o PDF: ${mensagemErro(e)}`);
    } finally {
      setLendo(null);
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    if (link && !/^https:\/\//i.test(link.trim())) return setErro("O link do documento precisa começar com https://");
    setSalvando(true);
    const dados: Record<string, unknown> = {
      tipo, numero: numero.trim(), data_assinatura: assinatura || null, data_publicacao: publicacao || null,
      vigencia_inicio: inicio || null, vigencia_fim: fim || null, valor: lerNumero(valor), objeto: objeto.trim(),
      processo_sei: processo.trim() || null, documento_sei: documento.trim() || null, link_documento: link.trim() || null,
      altera_metas: alteraMetas,
    };
    if (leitura) {
      Object.assign(dados, { arquivo_nome: leitura.nome, arquivo_hash: leitura.hash, arquivo_paginas: leitura.paginas, texto: leitura.texto });
    }
    const r = existente
      ? await supabase.from("instrumentos").update(dados).eq("id", existente.id).select("id").single()
      : await supabase.from("instrumentos").insert({ ...dados, contrato_id: contratoId }).select("id").single();
    setSalvando(false);
    if (r.error) {
      const msg = /instrumentos_numero_unico/.test(r.error.message) ? "Já existe um instrumento deste tipo com este número neste contrato." : mensagemErro(r.error);
      return setErro(msg);
    }
    await onSalvo(r.data.id as string);
  }

  const outroContrato = leitura?.sugestao.contrato && leitura.sugestao.contrato !== contratoNumero.replace(/^CG\s*/i, "").trim();

  return (
    <form className="formulario destaque" onSubmit={salvar}>
      <h2>{existente ? "Editar documento" : "Novo documento do contrato"}</h2>

      <fieldset className="secao-form">
        <legend>Arquivo PDF</legend>
        <p className="nota">
          O PDF é lido aqui mesmo, no seu navegador: o sistema guarda o texto (para leitura e busca) e a impressão digital do arquivo.
          O PDF em si continua no SEI ou na pasta do Drive; cole o link abaixo.
        </p>
        <input type="file" accept="application/pdf,.pdf" aria-label="Escolher o PDF" onChange={(e) => void escolherPdf(e.target.files?.[0])} />
        {lendo && <p className="nota">{lendo}</p>}
        {existente?.arquivo_nome && !leitura && (
          <p className="nota">Arquivo já lido: {existente.arquivo_nome} · {existente.arquivo_paginas} página(s). Escolha outro PDF só se quiser substituir o texto.</p>
        )}
        {leitura && (
          <Aviso tipo="ok" titulo={`${leitura.nome} · ${leitura.paginas} página(s) lida(s)`}>
            <p className="mono quebra">Impressão digital (SHA-256): {leitura.hash}</p>
            <p>Os campos vazios foram preenchidos com o que o sistema encontrou no texto. Confira antes de salvar.</p>
          </Aviso>
        )}
        {leitura && leitura.paginasSemTexto > 0 && (
          <Aviso tipo="alerta">
            {leitura.paginasSemTexto} página(s) sem texto: provavelmente são imagens digitalizadas. Elas não aparecem na leitura nem na busca.
          </Aviso>
        )}
        {outroContrato && (
          <Aviso tipo="alerta">O documento menciona o Contrato de Gestão nº {leitura!.sugestao.contrato}, mas você está no contrato {contratoNumero}. Confira.</Aviso>
        )}
        {duplicado && <Aviso tipo="alerta">{duplicado}</Aviso>}
      </fieldset>

      <div className="grade-campos">
        <Campo rotulo="Tipo" id="in-tipo">
          <select id="in-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoInstrumento)}>
            {(Object.keys(TIPOS_INSTRUMENTO) as TipoInstrumento[]).map((t) => <option key={t} value={t}>{TIPOS_INSTRUMENTO[t]}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Número" id="in-num" ajuda="Ex.: 11º, 1ª. Vazio para o contrato original.">
          <input id="in-num" value={numero} onChange={(e) => setNumero(e.target.value)} />
        </Campo>
        <Campo rotulo="Assinatura" id="in-ass"><input id="in-ass" type="date" value={assinatura} onChange={(e) => setAssinatura(e.target.value)} /></Campo>
        <Campo rotulo="Publicação no DOE" id="in-pub"><input id="in-pub" type="date" value={publicacao} onChange={(e) => setPublicacao(e.target.value)} /></Campo>
        <Campo rotulo="Início da vigência" id="in-ini" ajuda="Necessário para formalizar o quadro de indicadores.">
          <input id="in-ini" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
        </Campo>
        <Campo rotulo="Fim da vigência" id="in-fim" ajuda="Vazio se acompanha o contrato.">
          <input id="in-fim" type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
        </Campo>
        <Campo rotulo="Valor (R$)" id="in-valor" ajuda="Opcional.">
          <input id="in-valor" inputMode="decimal" className="mono" value={valor} onChange={(e) => setValor(e.target.value)} />
        </Campo>
        <Campo rotulo="Processo SEI" id="in-proc"><input id="in-proc" className="mono" value={processo} onChange={(e) => setProcesso(e.target.value)} /></Campo>
        <Campo rotulo="Nº do documento no SEI" id="in-doc"><input id="in-doc" className="mono" value={documento} onChange={(e) => setDocumento(e.target.value)} /></Campo>
      </div>
      <Campo rotulo="Objeto (resumo)" id="in-obj" ajuda="Uma ou duas frases. Aparece na linha do tempo do contrato.">
        <textarea id="in-obj" rows={2} value={objeto} onChange={(e) => setObjeto(e.target.value)} />
      </Campo>
      <Campo rotulo="Link do documento (SEI ou pasta do Drive)" id="in-link" ajuda="Começa com https://">
        <input id="in-link" type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
      </Campo>
      <label className="check">
        <input type="checkbox" checked={alteraMetas} onChange={(e) => setAlteraMetas(e.target.checked)} />
        Este documento altera indicadores, metas ou pontuação
      </label>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <div className="linha-botoes">
        <button className="botao primario" type="submit" disabled={salvando || Boolean(lendo)}>{salvando ? "Salvando…" : "Salvar documento"}</button>
        <button type="button" className="botao-link" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}
