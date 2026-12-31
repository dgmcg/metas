-- =====================================================================
-- Sistema de Metas dos Contratos de Gestão · DGMCG/SES-PE
-- Fase 4 · Fiscalização mensal, apuração e validação trimestral (CTAI)
--
--   trimestre de cada contrato; resultado de cada indicador em cada mês
--   (produção, numerador/denominador, envio); impossibilitado de análise e
--   análise suspensa; pontos e IGQ calculados no banco; data de entrega do
--   relatório; validação que trava o trimestre; retificação com histórico.
--
-- Pré-requisitos: 001, 004 e 007.
-- Como usar: Supabase > SQL Editor > New query > colar este arquivo > Run.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Ajustes no quadro do contrato (Fase 3)
-- ---------------------------------------------------------------------
alter table public.quadro_itens
  add column valorado boolean not null default true,
  add column urgencia_emergencia boolean not null default false;
comment on column public.quadro_itens.valorado is
  'Produção: false = indicador de acompanhamento sem valoração financeira (só envio da informação).';
comment on column public.quadro_itens.urgencia_emergencia is
  'Produção de urgência e emergência: fora da compensação e do excedente (art. 15-A da Lei 15.210/2013).';

-- A conferência do quadro passa a aceitar produção sem valoração.
create or replace function public.problemas_quadro(p_quadro uuid, p_instrumento uuid default null)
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
    if r.categoria = 'quantitativo' and r.valorado then
      if coalesce(r.meta_mensal, 0) <= 0 then
        out := array_append(out, r.nome_curto || ': informe a meta mensal (volume contratado).');
      end if;
      if jsonb_array_length(r.faixas_repasse) = 0 then
        out := array_append(out, r.nome_curto || ': informe as faixas de repasse da produção.');
      end if;
    elsif r.categoria <> 'quantitativo' and q.regime = 'por_indicador' and coalesce(r.desconto_percentual, 0) <= 0 then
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
  where qi.quadro_id = p_quadro and i.categoria = 'quantitativo' and qi.valorado;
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

-- ---------------------------------------------------------------------
-- 2. Tipos
-- ---------------------------------------------------------------------
create type public.status_trimestre as enum ('aberto', 'validado', 'em_retificacao');
create type public.situacao_resultado as enum ('apurado', 'impossibilitado', 'suspenso');
create type public.motivo_impossibilitado as enum ('nao_enviado', 'incompleto', 'ilegivel', 'confuso', 'corrompido');

-- ---------------------------------------------------------------------
-- 3. Trimestre, entrega do relatório e resultados
-- ---------------------------------------------------------------------
create table public.trimestres (
  id              uuid primary key default gen_random_uuid(),
  contrato_id     uuid not null references public.contratos (id) on delete cascade,
  ano             int not null check (ano between 2000 and 2100),
  trimestre       int not null check (trimestre between 1 and 4),
  status          public.status_trimestre not null default 'aberto',
  versao          int not null default 0,
  numero_parecer  text,
  textos          jsonb not null default '{}'::jsonb check (jsonb_typeof(textos) = 'object'),
  justificativa_retificacao text,
  criado_por      uuid references public.usuarios (id),
  criado_em       timestamptz not null default now(),
  validado_por    uuid references public.usuarios (id),
  validado_em     timestamptz,
  unique (contrato_id, ano, trimestre)
);
comment on table public.trimestres is
  'Trimestre de avaliação de um contrato. Validado = travado; corrigir só por retificação, que guarda a versão anterior.';
comment on column public.trimestres.textos is
  'Textos do parecer escritos pela CTAI (identificação, análises, informações financeiras, CMA, considerações, membros).';
comment on column public.trimestres.versao is 'Quantas vezes o trimestre já foi validado (1 = validação original; 2 em diante = retificações).';

create table public.entregas (
  contrato_id   uuid not null references public.contratos (id) on delete cascade,
  competencia   date not null check (extract(day from competencia) = 1),
  data_entrega  date,
  observacao    text,
  registrado_por uuid references public.usuarios (id),
  registrado_em timestamptz not null default now(),
  primary key (contrato_id, competencia)
);
comment on table public.entregas is 'Data em que a unidade entregou o relatório assistencial da competência (prazo: dia 20 do mês seguinte ou próximo dia útil).';

create table public.resultados (
  id              uuid primary key default gen_random_uuid(),
  trimestre_id    uuid not null references public.trimestres (id) on delete cascade,
  competencia     date not null check (extract(day from competencia) = 1),
  quadro_item_id  uuid not null references public.quadro_itens (id),
  componente_id   uuid references public.ficha_componentes (id),
  numerador       numeric,
  denominador     numeric,
  valor           numeric,
  situacao        public.situacao_resultado not null default 'apurado',
  motivo          public.motivo_impossibilitado,
  condicao_zera   boolean not null default false,
  justificativa   text,
  pontos          numeric,
  cumprida        boolean,
  lancado_por     uuid references public.usuarios (id),
  lancado_em      timestamptz not null default now(),
  atualizado_por  uuid references public.usuarios (id),
  atualizado_em   timestamptz not null default now(),
  check (situacao <> 'impossibilitado' or motivo is not null),
  check (not condicao_zera or btrim(coalesce(justificativa, '')) <> '')
);
comment on column public.resultados.componente_id is 'Meta da ficha (ex.: LPP Grupo A). Vazio para produção.';
comment on column public.resultados.valor is 'Resultado do mês. Com numerador e denominador, o banco calcula; sem eles, vale o valor informado. Envio: 1 = enviado, 0 = não.';
comment on column public.resultados.condicao_zera is 'Condição da ficha não atendida que zera a pontuação (ex.: pesquisa de satisfação abaixo de 10% dos atendimentos).';
create unique index resultados_unico on public.resultados
  (quadro_item_id, coalesce(componente_id, '00000000-0000-0000-0000-000000000000'::uuid), competencia);
create index resultados_trimestre_idx on public.resultados (trimestre_id, competencia);

create table public.trimestre_versoes (
  id            uuid primary key default gen_random_uuid(),
  trimestre_id  uuid not null references public.trimestres (id) on delete cascade,
  versao        int not null,
  validado_por  uuid references public.usuarios (id),
  validado_em   timestamptz not null,
  numero_parecer text,
  resultados    jsonb not null,
  textos        jsonb not null,
  unique (trimestre_id, versao)
);
comment on table public.trimestre_versoes is 'Fotografia de cada validação. É o que permite o quadro "Onde se lê / Leia-se" de uma retificação.';

-- ---------------------------------------------------------------------
-- 4. Cálculos
-- ---------------------------------------------------------------------
-- Multiplicador do resultado pela unidade de medida da ficha.
create function public.fator_unidade(p_unidade text)
returns numeric language sql immutable as $$
  select case
    when p_unidade ~* '1\.?000|por mil' then 1000
    when p_unidade like '%\%%' then 100
    else 1 end;
$$;

-- A meta do componente foi cumprida?
create function public.cumpre_componente(p_comp public.ficha_componentes, p_valor numeric)
returns boolean language plpgsql immutable as $$
declare f jsonb; maxp numeric;
begin
  if p_valor is null then return false; end if;
  if p_comp.tipo_regra = 'envio' then return p_valor >= 1; end if;
  if p_comp.tipo_regra = 'tudo_ou_nada' then
    return case p_comp.operador
      when '<=' then p_valor <= p_comp.valor when '<' then p_valor < p_comp.valor
      when '>=' then p_valor >= p_comp.valor when '>' then p_valor > p_comp.valor
      when '=' then p_valor = p_comp.valor end;
  end if;
  select max((x ->> 'pontos')::numeric) into maxp from jsonb_array_elements(p_comp.faixas) x;
  for f in select * from jsonb_array_elements(p_comp.faixas) loop
    if public.faixa_contem(f, p_valor) then return (f ->> 'pontos')::numeric = maxp; end if;
  end loop;
  return false;
end;
$$;

-- Valor de uma tabela de faixas (ex.: % a pagar para um IGQ, % de repasse para a produção).
create function public.valor_faixas(p_faixas jsonb, p_valor numeric)
returns numeric language plpgsql immutable as $$
declare f jsonb;
begin
  if p_valor is null then return null; end if;
  for f in select * from jsonb_array_elements(p_faixas) loop
    if public.faixa_contem(f, p_valor) then return (f ->> 'pontos')::numeric; end if;
  end loop;
  return null;
end;
$$;

-- Prepara cada resultado: confere o trimestre e a competência, calcula valor, pontos e cumprimento.
create function public.resultado_ao_gravar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t public.trimestres; qi public.quadro_itens; q public.contrato_quadros; cat public.categoria_indicador;
  comp public.ficha_componentes; v public.ficha_versoes; mes_ini date;
begin
  select * into t from public.trimestres where id = new.trimestre_id;
  if t.status = 'validado' then
    raise exception 'O %º trimestre de % já foi validado. Para corrigir, abra uma retificação.', t.trimestre, t.ano;
  end if;
  mes_ini := make_date(t.ano, (t.trimestre - 1) * 3 + 1, 1);
  if new.competencia < mes_ini or new.competencia > (mes_ini + interval '2 months')::date then
    raise exception 'A competência % não pertence ao %º trimestre de %.', to_char(new.competencia, 'MM/YYYY'), t.trimestre, t.ano;
  end if;
  select * into qi from public.quadro_itens where id = new.quadro_item_id;
  select * into q from public.contrato_quadros where id = qi.quadro_id;
  if q.contrato_id <> t.contrato_id then raise exception 'O indicador não é do quadro deste contrato.'; end if;
  if q.status = 'rascunho' or q.vigencia_inicio > new.competencia or (q.vigencia_fim is not null and q.vigencia_fim < new.competencia) then
    raise exception 'O quadro deste indicador não estava vigente em %.', to_char(new.competencia, 'MM/YYYY');
  end if;
  select categoria into cat from public.indicadores where id = qi.indicador_id;
  select * into v from public.ficha_versoes where id = qi.ficha_versao_id;

  if new.situacao = 'suspenso' and cat <> 'quantitativo' then
    raise exception 'Análise suspensa só se aplica a indicadores de produção.';
  end if;
  if new.situacao <> 'impossibilitado' then new.motivo := null; end if;

  -- valor: calculado quando há numerador e denominador
  if new.numerador is not null and new.denominador is not null then
    if new.denominador = 0 then
      new.valor := 0;
    else
      new.valor := round(new.numerador / new.denominador * public.fator_unidade(v.unidade_medida), 4);
    end if;
  end if;

  new.pontos := null;
  new.cumprida := null;
  if new.componente_id is not null then
    select * into comp from public.ficha_componentes where id = new.componente_id;
    if comp.versao_id <> qi.ficha_versao_id then raise exception 'A meta escolhida não é da ficha deste indicador.'; end if;
    if new.situacao = 'impossibilitado' or new.condicao_zera then
      new.pontos := case when cat = 'igq' then 0 end;
      new.cumprida := false;
    elsif new.situacao = 'apurado' then
      new.cumprida := public.cumpre_componente(comp, new.valor);
      if cat = 'igq' then new.pontos := coalesce(public.pontos_componente(comp, new.valor), 0); end if;
    end if;
  elsif cat = 'quantitativo' and not qi.valorado then
    new.cumprida := case when new.situacao = 'apurado' then coalesce(new.valor, 0) >= 1 else false end;
  end if;

  if tg_op = 'INSERT' then
    new.lancado_por := auth.uid();
    new.lancado_em := now();
  end if;
  new.atualizado_por := auth.uid();
  new.atualizado_em := now();
  return new;
end;
$$;
create trigger trg_resultado_ao_gravar before insert or update on public.resultados
  for each row execute function public.resultado_ao_gravar();

create function public.resultado_ao_excluir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.trimestres where id = old.trimestre_id and status = 'validado') then
    raise exception 'Trimestre validado: os resultados não podem ser apagados.';
  end if;
  return old;
end;
$$;
create trigger trg_resultado_ao_excluir before delete on public.resultados
  for each row execute function public.resultado_ao_excluir();

-- Textos do trimestre só mudam com o trimestre aberto ou em retificação.
create function public.trimestre_ao_alterar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.contrato_id <> old.contrato_id or new.ano <> old.ano or new.trimestre <> old.trimestre then
    raise exception 'Contrato, ano e trimestre não podem ser alterados.';
  end if;
  if old.status = 'validado' and (new.textos is distinct from old.textos or new.numero_parecer is distinct from old.numero_parecer)
     and new.status = 'validado' then
    raise exception 'Trimestre validado. Para mudar o parecer, abra uma retificação.';
  end if;
  return new;
end;
$$;
create trigger trg_trimestre_ao_alterar before update on public.trimestres
  for each row execute function public.trimestre_ao_alterar();

-- Itens do quadro vigentes em cada mês do trimestre (o que a CTAI precisa lançar).
create function public.itens_do_trimestre(p_trimestre uuid)
returns table (competencia date, quadro_id uuid, quadro_item_id uuid, indicador_id uuid, categoria public.categoria_indicador,
               componente_id uuid, valorado boolean, nome text)
language sql stable security definer set search_path = public as $$
  with t as (select * from public.trimestres where id = p_trimestre and public.tem_algum_acesso()),
  meses as (
    select (make_date(t.ano, (t.trimestre - 1) * 3 + 1, 1) + (n || ' months')::interval)::date as competencia, t.contrato_id
    from t, generate_series(0, 2) n
  )
  select m.competencia, qi.quadro_id, qi.id, qi.indicador_id, i.categoria, c.id,
         qi.valorado, i.nome_curto || coalesce(' · ' || nullif(c.rotulo, ''), '')
  from meses m
  join public.contrato_quadros q on q.id = public.quadro_vigente(m.contrato_id, m.competencia)
  join public.quadro_itens qi on qi.quadro_id = q.id
  join public.indicadores i on i.id = qi.indicador_id
  left join public.ficha_componentes c on c.versao_id = qi.ficha_versao_id and i.categoria <> 'quantitativo'
  order by m.competencia, qi.ordem, c.ordem;
$$;

-- IGQ de cada mês do trimestre e o % do valor global a pagar.
create function public.igq_do_trimestre(p_trimestre uuid)
returns table (competencia date, pontos numeric, lancados int, esperados int, percentual_pago numeric)
language sql stable security definer set search_path = public as $$
  select it.competencia,
         coalesce(sum(r.pontos), 0),
         count(r.id)::int,
         count(*)::int,
         case when count(r.id) = count(*) then public.valor_faixas(q.tabela_igq, coalesce(sum(r.pontos), 0)) end
  from public.itens_do_trimestre(p_trimestre) it
  join public.contrato_quadros q on q.id = it.quadro_id and q.regime = 'igq'
  left join public.resultados r on r.trimestre_id = p_trimestre and r.quadro_item_id = it.quadro_item_id
       and r.componente_id = it.componente_id and r.competencia = it.competencia
  where it.categoria = 'igq'
  group by it.competencia, q.tabela_igq
  order by it.competencia;
$$;

-- O que falta para validar o trimestre.
create function public.pendencias_trimestre(p_trimestre uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare out text[] := '{}'; r record; n int;
begin
  select count(*) into n from public.itens_do_trimestre(p_trimestre);
  if n = 0 then
    return array['Nenhum quadro de indicadores contratual vigente nos meses deste trimestre. Formalize o quadro no Acervo.'];
  end if;
  for r in
    select it.nome, it.competencia
    from public.itens_do_trimestre(p_trimestre) it
    left join public.resultados x on x.trimestre_id = p_trimestre and x.quadro_item_id = it.quadro_item_id
         and x.competencia = it.competencia and x.componente_id is not distinct from it.componente_id
    where x.id is null
    order by it.competencia, it.nome
  loop
    out := array_append(out, to_char(r.competencia, 'MM/YYYY') || ': falta lançar ' || r.nome || '.');
  end loop;
  for r in
    select it.nome, it.competencia
    from public.itens_do_trimestre(p_trimestre) it
    join public.resultados x on x.trimestre_id = p_trimestre and x.quadro_item_id = it.quadro_item_id
         and x.competencia = it.competencia and x.componente_id is not distinct from it.componente_id
    where x.situacao = 'apurado' and x.valor is null
  loop
    out := array_append(out, to_char(r.competencia, 'MM/YYYY') || ': ' || r.nome || ' sem resultado.');
  end loop;
  return out;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Fluxo: abrir, validar, retificar
-- ---------------------------------------------------------------------
create function public.pode_fiscalizar()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_acesso('fiscalizacao', 'edicao');
$$;

create function public.abrir_trimestre(p_contrato uuid, p_ano int, p_trimestre int)
returns uuid language plpgsql security definer set search_path = public as $$
declare novo uuid; ant public.trimestres;
begin
  if not public.pode_fiscalizar() then raise exception 'Apenas quem tem edição na Fiscalização abre trimestres.'; end if;
  select id into novo from public.trimestres where contrato_id = p_contrato and ano = p_ano and trimestre = p_trimestre;
  if found then return novo; end if;
  -- os textos que se repetem (identificação, membros) começam iguais aos do último trimestre
  select * into ant from public.trimestres where contrato_id = p_contrato order by ano desc, trimestre desc limit 1;
  insert into public.trimestres (contrato_id, ano, trimestre, textos, criado_por)
  values (p_contrato, p_ano, p_trimestre,
          coalesce((select jsonb_object_agg(k, v) from jsonb_each(ant.textos) as e(k, v)
                    where k in ('identificacao', 'membros', 'introducao_extra')), '{}'::jsonb),
          auth.uid())
  returning id into novo;
  return novo;
end;
$$;

create function public.validar_trimestre(p_trimestre uuid, p_numero_parecer text)
returns void language plpgsql security definer set search_path = public as $$
declare t public.trimestres; p text[];
begin
  if not public.pode_fiscalizar() then raise exception 'Apenas quem tem edição na Fiscalização valida o trimestre.'; end if;
  select * into t from public.trimestres where id = p_trimestre for update;
  if not found then raise exception 'Trimestre não encontrado.'; end if;
  if t.status = 'validado' then raise exception 'Este trimestre já está validado.'; end if;
  if btrim(coalesce(p_numero_parecer, '')) = '' then raise exception 'Informe o número do parecer técnico.'; end if;
  p := public.pendencias_trimestre(p_trimestre);
  if cardinality(p) > 0 then raise exception 'O trimestre ainda tem pendências: %', array_to_string(p, ' | '); end if;
  update public.trimestres
     set status = 'validado', versao = versao + 1, numero_parecer = btrim(p_numero_parecer),
         validado_por = auth.uid(), validado_em = now()
   where id = p_trimestre;
  insert into public.trimestre_versoes (trimestre_id, versao, validado_por, validado_em, numero_parecer, resultados, textos)
  select t.id, t.versao + 1, auth.uid(), now(), btrim(p_numero_parecer),
         coalesce((select jsonb_agg(to_jsonb(r) - 'lancado_por' - 'atualizado_por' order by r.competencia, r.quadro_item_id, r.componente_id)
                   from public.resultados r where r.trimestre_id = t.id), '[]'::jsonb),
         t.textos;
end;
$$;

create function public.abrir_retificacao(p_trimestre uuid, p_justificativa text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.pode_fiscalizar() then raise exception 'Apenas quem tem edição na Fiscalização abre retificações.'; end if;
  if btrim(coalesce(p_justificativa, '')) = '' then raise exception 'Explique o motivo da retificação.'; end if;
  update public.trimestres set status = 'em_retificacao', justificativa_retificacao = btrim(p_justificativa)
   where id = p_trimestre and status = 'validado';
  if not found then raise exception 'Só um trimestre validado pode ser retificado.'; end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Auditoria e segurança
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['trimestres', 'entregas', 'resultados'] loop
    execute format(
      'create trigger trg_auditoria after insert or update or delete on public.%I
         for each row execute function public.registrar_auditoria()', t);
  end loop;
end;
$$;

alter table public.trimestres        enable row level security;
alter table public.entregas          enable row level security;
alter table public.resultados        enable row level security;
alter table public.trimestre_versoes enable row level security;
revoke all on public.trimestres, public.entregas, public.resultados, public.trimestre_versoes from anon;

create policy trimestres_ler on public.trimestres for select to authenticated using ((select public.tem_algum_acesso()));
create policy trimestres_alterar on public.trimestres for update to authenticated
  using ((select public.pode_fiscalizar())) with check ((select public.pode_fiscalizar()));
revoke insert, update, delete on public.trimestres from authenticated;
grant update (textos) on public.trimestres to authenticated;

create policy entregas_ler on public.entregas for select to authenticated using ((select public.tem_algum_acesso()));
create policy entregas_incluir on public.entregas for insert to authenticated with check ((select public.pode_fiscalizar()));
create policy entregas_alterar on public.entregas for update to authenticated
  using ((select public.pode_fiscalizar())) with check ((select public.pode_fiscalizar()));
create policy entregas_excluir on public.entregas for delete to authenticated using ((select public.pode_fiscalizar()));

create policy resultados_ler on public.resultados for select to authenticated using ((select public.tem_algum_acesso()));
create policy resultados_incluir on public.resultados for insert to authenticated with check ((select public.pode_fiscalizar()));
create policy resultados_alterar on public.resultados for update to authenticated
  using ((select public.pode_fiscalizar())) with check ((select public.pode_fiscalizar()));
create policy resultados_excluir on public.resultados for delete to authenticated using ((select public.pode_fiscalizar()));
revoke update on public.resultados from authenticated;
grant update (numerador, denominador, valor, situacao, motivo, condicao_zera, justificativa) on public.resultados to authenticated;

create policy versoes_tri_ler on public.trimestre_versoes for select to authenticated using ((select public.tem_algum_acesso()));
revoke insert, update, delete, truncate on public.trimestre_versoes from authenticated;

revoke execute on function public.resultado_ao_gravar() from public, anon, authenticated;
revoke execute on function public.resultado_ao_excluir() from public, anon, authenticated;
revoke execute on function public.trimestre_ao_alterar() from public, anon, authenticated;
revoke execute on function public.abrir_trimestre(uuid, int, int) from anon;
revoke execute on function public.validar_trimestre(uuid, text) from anon;
revoke execute on function public.abrir_retificacao(uuid, text) from anon;
revoke execute on function public.pendencias_trimestre(uuid) from anon;
revoke execute on function public.itens_do_trimestre(uuid) from anon;
revoke execute on function public.igq_do_trimestre(uuid) from anon;

commit;
