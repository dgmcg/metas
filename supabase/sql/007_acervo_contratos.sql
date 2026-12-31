-- =====================================================================
-- Sistema de Metas dos Contratos de Gestão · DGMCG/SES-PE
-- Fase 3 · Acervo contratual e aplicação ao contrato
--
--   instrumentos (contrato, termos aditivos, rerratificações, apostilamentos)
--   com texto lido do PDF e busca; quadro de indicadores de cada contrato,
--   que nasce em rascunho e só vira contratual ligado a um instrumento;
--   vigência de cada quadro, para saber qual valia em cada competência.
--
-- Pré-requisitos: 001_fundacao.sql e 004_catalogo.sql.
-- Como usar: Supabase > SQL Editor > New query > colar este arquivo > Run.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Tipos
-- ---------------------------------------------------------------------
create type public.tipo_instrumento as enum ('contrato', 'termo_aditivo', 'rerratificacao', 'apostilamento', 'outro');
create type public.status_quadro as enum ('rascunho', 'contratual', 'substituido');

-- ---------------------------------------------------------------------
-- 2. Instrumentos do acervo
-- ---------------------------------------------------------------------
create table public.instrumentos (
  id               uuid primary key default gen_random_uuid(),
  contrato_id      uuid not null references public.contratos (id) on delete cascade,
  tipo             public.tipo_instrumento not null,
  numero           text not null default '',
  data_assinatura  date,
  data_publicacao  date,
  vigencia_inicio  date,
  vigencia_fim     date,
  valor            numeric(16, 2),
  objeto           text not null default '',
  processo_sei     text,
  documento_sei    text,
  link_documento   text check (link_documento is null or link_documento ~* '^https://'),
  altera_metas     boolean not null default false,
  arquivo_nome     text,
  arquivo_hash     text check (arquivo_hash is null or arquivo_hash ~ '^[0-9a-f]{64}$'),
  arquivo_paginas  int,
  texto            text,
  texto_busca      tsvector generated always as (
                     to_tsvector('portuguese', coalesce(objeto, '') || ' ' || coalesce(texto, ''))) stored,
  criado_por       uuid references public.usuarios (id),
  criado_em        timestamptz not null default now(),
  atualizado_por   uuid references public.usuarios (id),
  atualizado_em    timestamptz not null default now(),
  check (vigencia_fim is null or vigencia_inicio is null or vigencia_fim >= vigencia_inicio)
);
comment on table public.instrumentos is
  'Acervo: contrato, termos aditivos, rerratificações e apostilamentos. O documento oficial é o PDF do SEI; aqui ficam os dados, o link, a impressão digital (SHA-256) e o texto para leitura e busca.';
comment on column public.instrumentos.arquivo_hash is 'SHA-256 do PDF calculado no navegador. Prova que o arquivo anexado é o mesmo.';
comment on column public.instrumentos.altera_metas is 'Marca os instrumentos que mudam indicadores, metas ou pontuação.';
create unique index instrumentos_numero_unico on public.instrumentos (contrato_id, tipo, lower(numero)) where numero <> '';
create index instrumentos_contrato_idx on public.instrumentos (contrato_id, vigencia_inicio);
create index instrumentos_busca_idx on public.instrumentos using gin (texto_busca);

create function public.instrumento_ao_gravar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.criado_por := auth.uid();
    new.criado_em := now();
  else
    new.criado_por := old.criado_por;
    new.criado_em := old.criado_em;
  end if;
  new.atualizado_por := auth.uid();
  new.atualizado_em := now();
  return new;
end;
$$;
create trigger trg_instrumento_ao_gravar before insert or update on public.instrumentos
  for each row execute function public.instrumento_ao_gravar();

-- ---------------------------------------------------------------------
-- 3. Quadro de indicadores do contrato
-- ---------------------------------------------------------------------
create table public.contrato_quadros (
  id               uuid primary key default gen_random_uuid(),
  contrato_id      uuid not null references public.contratos (id) on delete cascade,
  versao           int not null,
  status           public.status_quadro not null default 'rascunho',
  regime           public.regime_qualidade not null default 'igq',
  tabela_igq       jsonb not null default
    '[{"de":90,"inclui_de":true,"ate":null,"inclui_ate":true,"pontos":10},
      {"de":80,"inclui_de":true,"ate":90,"inclui_ate":false,"pontos":8},
      {"de":70,"inclui_de":true,"ate":80,"inclui_ate":false,"pontos":6},
      {"de":60,"inclui_de":true,"ate":70,"inclui_ate":false,"pontos":4},
      {"de":50,"inclui_de":true,"ate":60,"inclui_ate":false,"pontos":2},
      {"de":null,"inclui_de":true,"ate":50,"inclui_ate":false,"pontos":0}]'::jsonb
    check (jsonb_typeof(tabela_igq) = 'array'),
  instrumento_id   uuid references public.instrumentos (id),
  vigencia_inicio  date,
  vigencia_fim     date,
  motivo_alteracao text,
  observacoes      text,
  criado_por       uuid references public.usuarios (id),
  criado_em        timestamptz not null default now(),
  atualizado_por   uuid references public.usuarios (id),
  atualizado_em    timestamptz not null default now(),
  formalizado_por  uuid references public.usuarios (id),
  formalizado_em   timestamptz,
  unique (contrato_id, versao)
);
comment on table public.contrato_quadros is
  'Quais indicadores valem para o contrato, com que meta e valoração. Nasce em rascunho; vira contratual quando ligado ao instrumento que o formalizou.';
comment on column public.contrato_quadros.tabela_igq is
  'Pontuação do IGQ → % do valor global a pagar (faixas). Padrão do 11º TA do HMA: 90–100 = 10%; 80–89 = 8%; … < 50 = 0%.';
create unique index contrato_quadros_um_rascunho on public.contrato_quadros (contrato_id) where status = 'rascunho';
create unique index contrato_quadros_inicio_unico on public.contrato_quadros (contrato_id, vigencia_inicio) where status <> 'rascunho';

create table public.quadro_itens (
  id                  uuid primary key default gen_random_uuid(),
  quadro_id           uuid not null references public.contrato_quadros (id) on delete cascade,
  indicador_id        uuid not null references public.indicadores (id),
  ficha_versao_id     uuid not null references public.ficha_versoes (id),
  ordem               int not null default 0,
  meta_mensal         numeric,
  faixas_repasse      jsonb not null default '[]'::jsonb check (jsonb_typeof(faixas_repasse) = 'array'),
  desconto_percentual numeric(7, 4),
  observacao          text,
  unique (quadro_id, indicador_id)
);
comment on column public.quadro_itens.meta_mensal is 'Produção: volume contratado por mês.';
comment on column public.quadro_itens.faixas_repasse is
  'Produção: % do volume alcançado → % do valor global (ex.: de 85% em diante = 5%).';
comment on column public.quadro_itens.desconto_percentual is
  'Modelo anterior (por indicador): % de desconto do repasse mensal quando a meta não é cumprida.';

-- Novo quadro: versão sequencial, nasce rascunho.
create function public.quadro_ao_incluir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select coalesce(max(versao), 0) + 1 into new.versao from public.contrato_quadros where contrato_id = new.contrato_id;
  new.status := 'rascunho';
  new.instrumento_id := null;
  new.vigencia_inicio := null;
  new.vigencia_fim := null;
  new.formalizado_por := null;
  new.formalizado_em := null;
  new.criado_por := auth.uid();
  new.criado_em := now();
  new.atualizado_por := auth.uid();
  new.atualizado_em := now();
  return new;
end;
$$;
create trigger trg_quadro_ao_incluir before insert on public.contrato_quadros
  for each row execute function public.quadro_ao_incluir();

-- Conteúdo do quadro só muda em rascunho.
create function public.quadro_ao_alterar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  controle text[] := array['status', 'instrumento_id', 'vigencia_inicio', 'vigencia_fim',
                           'formalizado_por', 'formalizado_em', 'atualizado_por', 'atualizado_em'];
begin
  if new.contrato_id <> old.contrato_id or new.versao <> old.versao then
    raise exception 'O contrato e o número da versão do quadro não podem ser alterados.';
  end if;
  if (to_jsonb(new) - controle) is distinct from (to_jsonb(old) - controle) then
    if old.status <> 'rascunho' then
      raise exception 'Este quadro já é contratual (situação: %). Para mudar, crie uma nova versão.', old.status;
    end if;
    new.atualizado_por := auth.uid();
    new.atualizado_em := now();
  end if;
  return new;
end;
$$;
create trigger trg_quadro_ao_alterar before update on public.contrato_quadros
  for each row execute function public.quadro_ao_alterar();

create function public.quadro_ao_excluir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status <> 'rascunho' then
    raise exception 'Só quadros em rascunho podem ser excluídos. Os contratuais ficam no histórico.';
  end if;
  return old;
end;
$$;
create trigger trg_quadro_ao_excluir before delete on public.contrato_quadros
  for each row execute function public.quadro_ao_excluir();

create function public.item_ao_mudar()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status public.status_quadro; v_id uuid; v_ind uuid;
begin
  v_id := case when tg_op = 'DELETE' then old.quadro_id else new.quadro_id end;
  select status into v_status from public.contrato_quadros where id = v_id;
  if v_status is null and tg_op = 'DELETE' then return old; end if;
  if v_status is distinct from 'rascunho' then
    raise exception 'O quadro já é contratual. Para mudar, crie uma nova versão.';
  end if;
  if tg_op <> 'DELETE' then
    if tg_op = 'UPDATE' and new.quadro_id <> old.quadro_id then
      raise exception 'Um item não pode mudar de quadro.';
    end if;
    select indicador_id into v_ind from public.ficha_versoes where id = new.ficha_versao_id;
    if v_ind is distinct from new.indicador_id then
      raise exception 'A versão da ficha escolhida não é deste indicador.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger trg_item_ao_mudar before insert or update or delete on public.quadro_itens
  for each row execute function public.item_ao_mudar();

-- ---------------------------------------------------------------------
-- 4. Conferência e formalização
-- ---------------------------------------------------------------------
-- Pontos de uma versão de ficha (soma das metas).
create function public.pontos_ficha(p_versao uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(pontos_max), 0) from public.ficha_componentes where versao_id = p_versao;
$$;

-- Maior % de uma tabela de faixas.
create function public.maximo_faixas(p jsonb)
returns numeric language sql immutable as $$
  select coalesce(max((x ->> 'pontos')::numeric), 0) from jsonb_array_elements(p) x;
$$;

create function public.problemas_quadro(p_quadro uuid, p_instrumento uuid default null)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  q public.contrato_quadros;
  ins public.instrumentos;
  out text[] := '{}';
  n int;
  soma numeric;
  r record;
begin
  select * into q from public.contrato_quadros where id = p_quadro;
  if not found then return array['Quadro não encontrado.']; end if;

  select count(*) into n from public.quadro_itens where quadro_id = p_quadro;
  if n = 0 then out := array_append(out, 'O quadro não tem indicadores.'); end if;

  for r in
    select i.nome_curto, v.versao, v.status, i.categoria, qi.*
    from public.quadro_itens qi
    join public.indicadores i on i.id = qi.indicador_id
    join public.ficha_versoes v on v.id = qi.ficha_versao_id
    where qi.quadro_id = p_quadro
  loop
    if r.status <> 'aprovada' then
      out := array_append(out, r.nome_curto || ': a ficha usada (versão ' || r.versao || ') não está aprovada.');
    end if;
    if r.categoria = 'quantitativo' then
      if coalesce(r.meta_mensal, 0) <= 0 then
        out := array_append(out, r.nome_curto || ': informe a meta mensal (volume contratado).');
      end if;
      if jsonb_array_length(r.faixas_repasse) = 0 then
        out := array_append(out, r.nome_curto || ': informe as faixas de repasse da produção.');
      end if;
    elsif q.regime = 'por_indicador' and coalesce(r.desconto_percentual, 0) <= 0 then
      out := array_append(out, r.nome_curto || ': informe o % de desconto do modelo anterior.');
    end if;
  end loop;

  if q.regime = 'igq' then
    select coalesce(sum(public.pontos_ficha(qi.ficha_versao_id)), 0) into soma
    from public.quadro_itens qi join public.indicadores i on i.id = qi.indicador_id
    where qi.quadro_id = p_quadro and i.categoria = 'igq';
    if soma <> 100 then
      out := array_append(out, 'Os indicadores do IGQ somam ' || soma || ' pontos. Precisam somar 100.');
    end if;
    if jsonb_array_length(q.tabela_igq) = 0 then
      out := array_append(out, 'Preencha a tabela de pontuação do IGQ → % a pagar.');
    end if;
  end if;

  select coalesce(sum(public.maximo_faixas(qi.faixas_repasse)), 0), count(*) into soma, n
  from public.quadro_itens qi join public.indicadores i on i.id = qi.indicador_id
  where qi.quadro_id = p_quadro and i.categoria = 'quantitativo';
  if n > 0 and soma <> 20 then
    out := array_append(out, 'As metas de produção somam ' || soma || '% do valor global. A parte de produção é 20%.');
  end if;

  if p_instrumento is not null then
    select * into ins from public.instrumentos where id = p_instrumento;
    if not found or ins.contrato_id <> q.contrato_id then
      out := array_append(out, 'O instrumento escolhido não é deste contrato.');
    elsif ins.vigencia_inicio is null then
      out := array_append(out, 'Informe no acervo o início de vigência do instrumento escolhido.');
    elsif exists (select 1 from public.contrato_quadros x where x.contrato_id = q.contrato_id
                    and x.status <> 'rascunho' and x.vigencia_inicio = ins.vigencia_inicio) then
      out := array_append(out, 'Já existe um quadro contratual com início de vigência em ' ||
                               to_char(ins.vigencia_inicio, 'DD/MM/YYYY') || '.');
    end if;
  end if;
  return out;
end;
$$;

-- Recalcula o fim de vigência e a situação dos quadros formalizados de um contrato:
-- cada um vale até a véspera do seguinte; o mais recente é o contratual.
create function public.reorganizar_quadros(p_contrato uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record; ultimo uuid;
begin
  for r in
    select id, lead(vigencia_inicio) over (order by vigencia_inicio) as proximo
    from public.contrato_quadros where contrato_id = p_contrato and status <> 'rascunho'
  loop
    update public.contrato_quadros
       set vigencia_fim = r.proximo - 1,
           status = (case when r.proximo is null then 'contratual' else 'substituido' end)::public.status_quadro
     where id = r.id;
    if r.proximo is null then ultimo := r.id; end if;
  end loop;
  if ultimo is not null then
    update public.contratos c set regime_qualidade = q.regime
      from public.contrato_quadros q where q.id = ultimo and c.id = p_contrato;
  end if;
end;
$$;

create function public.formalizar_quadro(p_quadro uuid, p_instrumento uuid)
returns void language plpgsql security definer set search_path = public as $$
declare q public.contrato_quadros; ins public.instrumentos; p text[];
begin
  if not public.pode_editar_modelagem() then
    raise exception 'Apenas quem tem edição na Modelagem formaliza o quadro de indicadores.';
  end if;
  select * into q from public.contrato_quadros where id = p_quadro for update;
  if not found then raise exception 'Quadro não encontrado.'; end if;
  if q.status <> 'rascunho' then raise exception 'Este quadro já foi formalizado.'; end if;
  p := public.problemas_quadro(p_quadro, p_instrumento);
  if cardinality(p) > 0 then
    raise exception 'O quadro ainda tem pendências: %', array_to_string(p, ' | ');
  end if;
  select * into ins from public.instrumentos where id = p_instrumento;
  update public.contrato_quadros
     set status = 'contratual', instrumento_id = p_instrumento, vigencia_inicio = ins.vigencia_inicio,
         formalizado_por = auth.uid(), formalizado_em = now()
   where id = p_quadro;
  perform public.reorganizar_quadros(q.contrato_id);
end;
$$;

-- Cria um rascunho copiando o quadro mais recente (ou vazio, se não houver).
create function public.novo_quadro(p_contrato uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare base public.contrato_quadros; novo uuid;
begin
  if not public.pode_editar_modelagem() then
    raise exception 'Apenas quem tem edição na Modelagem cria quadros de indicadores.';
  end if;
  if exists (select 1 from public.contrato_quadros where contrato_id = p_contrato and status = 'rascunho') then
    raise exception 'Este contrato já tem um quadro em rascunho.';
  end if;
  select * into base from public.contrato_quadros
   where contrato_id = p_contrato and status <> 'rascunho' order by vigencia_inicio desc nulls last limit 1;
  if not found then
    insert into public.contrato_quadros (contrato_id) values (p_contrato) returning id into novo;
    return novo;
  end if;
  insert into public.contrato_quadros (contrato_id, regime, tabela_igq, observacoes)
  values (p_contrato, base.regime, base.tabela_igq, base.observacoes) returning id into novo;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem, meta_mensal, faixas_repasse, desconto_percentual, observacao)
  select novo, indicador_id, ficha_versao_id, ordem, meta_mensal, faixas_repasse, desconto_percentual, observacao
  from public.quadro_itens where quadro_id = base.id;
  return novo;
end;
$$;

-- Qual quadro valia para o contrato numa data (ex.: o primeiro dia da competência).
create function public.quadro_vigente(p_contrato uuid, p_data date)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.contrato_quadros
  where contrato_id = p_contrato and status <> 'rascunho'
    and vigencia_inicio <= p_data and (vigencia_fim is null or vigencia_fim >= p_data)
    and public.tem_algum_acesso()
  limit 1;
$$;

-- Busca em todo o acervo. Devolve trechos com o termo entre « ».
create function public.buscar_acervo(p_termo text, p_limite int default 50)
returns table (instrumento_id uuid, contrato_id uuid, tipo public.tipo_instrumento, numero text, trecho text, relevancia real)
language sql stable set search_path = public as $$
  with q as (select websearch_to_tsquery('portuguese', p_termo) as consulta)
  select i.id, i.contrato_id, i.tipo, i.numero,
         ts_headline('portuguese', coalesce(i.objeto, '') || ' ' || coalesce(i.texto, ''), q.consulta,
                     'StartSel=«, StopSel=», MaxFragments=2, MaxWords=30, MinWords=12, FragmentDelimiter=" … "'),
         ts_rank(i.texto_busca, q.consulta)
  from public.instrumentos i, q
  where i.texto_busca @@ q.consulta
  order by 6 desc
  limit greatest(1, least(p_limite, 200));
$$;

-- ---------------------------------------------------------------------
-- 5. Auditoria
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['instrumentos', 'contrato_quadros', 'quadro_itens'] loop
    execute format(
      'create trigger trg_auditoria after insert or update or delete on public.%I
         for each row execute function public.registrar_auditoria()', t);
  end loop;
end;
$$;

-- A auditoria não precisa guardar o texto inteiro do documento a cada alteração.
create or replace function public.registrar_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_antes jsonb; v_depois jsonb; v_id text; r jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_antes := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_depois := to_jsonb(new); end if;
  if tg_table_name = 'instrumentos' then
    v_antes := v_antes - 'texto_busca'
      || case when v_antes ? 'texto' then jsonb_build_object('texto', '[' || length(v_antes ->> 'texto') || ' caracteres]') else '{}'::jsonb end;
    v_depois := v_depois - 'texto_busca'
      || case when v_depois ? 'texto' then jsonb_build_object('texto', '[' || length(v_depois ->> 'texto') || ' caracteres]') else '{}'::jsonb end;
  end if;
  r := coalesce(v_depois, v_antes);
  v_id := r ->> 'id';
  if v_id is null and tg_table_name = 'acessos' then
    v_id := (r ->> 'usuario_id') || ':' || (r ->> 'area');
  elsif v_id is null and tg_table_name = 'funcoes_aprovacao' then
    v_id := (r ->> 'usuario_id') || ':' || (r ->> 'funcao');
  end if;
  insert into public.auditoria (usuario_id, papel, tabela, operacao, registro_id, antes, depois)
  values (
    auth.uid(),
    coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user::text),
    tg_table_name, tg_op, v_id, v_antes, v_depois);
  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Segurança (RLS)
-- ---------------------------------------------------------------------
create function public.pode_editar_acervo()
returns boolean language sql stable security definer set search_path = public as $$
  select public.eh_admin() or public.tem_acesso('acervo', 'edicao');
$$;

alter table public.instrumentos     enable row level security;
alter table public.contrato_quadros enable row level security;
alter table public.quadro_itens     enable row level security;
revoke all on public.instrumentos, public.contrato_quadros, public.quadro_itens from anon;

create policy instrumentos_ler on public.instrumentos for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy instrumentos_incluir on public.instrumentos for insert to authenticated
  with check ((select public.pode_editar_acervo()));
create policy instrumentos_alterar on public.instrumentos for update to authenticated
  using ((select public.pode_editar_acervo())) with check ((select public.pode_editar_acervo()));
create policy instrumentos_excluir on public.instrumentos for delete to authenticated
  using ((select public.pode_editar_acervo()));
revoke update on public.instrumentos from authenticated;
grant update (tipo, numero, data_assinatura, data_publicacao, vigencia_inicio, vigencia_fim, valor, objeto,
              processo_sei, documento_sei, link_documento, altera_metas, arquivo_nome, arquivo_hash,
              arquivo_paginas, texto)
  on public.instrumentos to authenticated;

create policy quadros_ler on public.contrato_quadros for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy quadros_incluir on public.contrato_quadros for insert to authenticated
  with check ((select public.pode_editar_modelagem()));
create policy quadros_alterar on public.contrato_quadros for update to authenticated
  using ((select public.pode_editar_modelagem()) and status = 'rascunho')
  with check ((select public.pode_editar_modelagem()) and status = 'rascunho');
create policy quadros_excluir on public.contrato_quadros for delete to authenticated
  using ((select public.pode_editar_modelagem()) and status = 'rascunho');
revoke update on public.contrato_quadros from authenticated;
grant update (regime, tabela_igq, motivo_alteracao, observacoes) on public.contrato_quadros to authenticated;

create policy itens_ler on public.quadro_itens for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy itens_incluir on public.quadro_itens for insert to authenticated
  with check ((select public.pode_editar_modelagem()));
create policy itens_alterar on public.quadro_itens for update to authenticated
  using ((select public.pode_editar_modelagem())) with check ((select public.pode_editar_modelagem()));
create policy itens_excluir on public.quadro_itens for delete to authenticated
  using ((select public.pode_editar_modelagem()));

revoke execute on function public.instrumento_ao_gravar() from public, anon, authenticated;
revoke execute on function public.quadro_ao_incluir() from public, anon, authenticated;
revoke execute on function public.quadro_ao_alterar() from public, anon, authenticated;
revoke execute on function public.quadro_ao_excluir() from public, anon, authenticated;
revoke execute on function public.item_ao_mudar() from public, anon, authenticated;
revoke execute on function public.reorganizar_quadros(uuid) from public, anon, authenticated;
revoke execute on function public.formalizar_quadro(uuid, uuid) from anon;
revoke execute on function public.novo_quadro(uuid) from anon;
revoke execute on function public.problemas_quadro(uuid, uuid) from anon;
revoke execute on function public.quadro_vigente(uuid, date) from anon;
revoke execute on function public.buscar_acervo(text, int) from anon;
revoke execute on function public.pontos_ficha(uuid) from anon;

commit;
