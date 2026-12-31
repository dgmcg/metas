-- =====================================================================
-- Sistema de Metas · Fase 6 · Descontos
--
-- A partir do parecer CTAI validado, o banco gera os apontamentos de
-- desconto (produção por trimestre, IGQ por mês e, no modelo anterior,
-- indicador por mês), calcula o valor em R$ sobre o repasse mensal
-- cadastrado e acompanha o fluxo: notificação à OSS, defesa, decisão,
-- recurso hierárquico, decisão do recurso e aplicação no repasse.
-- A compensação de produção (art. 15-A da Lei 15.210/2013) é automática.
--
-- Todo cálculo é feito aqui, com dado validado (última validação do
-- trimestre). A tela não grava apontamento nem evento diretamente.
--
-- Rodar depois do 013. Pode rodar uma vez só.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Tipos
-- ---------------------------------------------------------------------
create type public.origem_apontamento as enum ('producao', 'igq', 'indicador');
create type public.status_desconto as enum
  ('apontado', 'notificado', 'em_defesa', 'defesa_decidida', 'em_recurso', 'recurso_decidido',
   'aplicado', 'compensado', 'sem_desconto', 'cancelado');
create type public.tipo_evento_desconto as enum
  ('geracao', 'notificacao', 'defesa', 'decisao_defesa', 'recurso', 'decisao_recurso',
   'aplicacao', 'compensacao', 'cancelamento', 'retificacao', 'base');
create type public.decisao_desconto as enum ('deferido', 'parcialmente_deferido', 'indeferido');

-- ---------------------------------------------------------------------
-- 2. Repasse mensal (base do valor em R$)
-- ---------------------------------------------------------------------
create table public.contrato_repasses (
  id              uuid primary key default gen_random_uuid(),
  contrato_id     uuid not null references public.contratos(id) on delete cascade,
  vigencia_inicio date not null check (extract(day from vigencia_inicio) = 1),
  vigencia_fim    date check (vigencia_fim is null or vigencia_fim >= vigencia_inicio),
  valor_mensal    numeric(14,2) not null check (valor_mensal > 0),
  rateio_indireto numeric(14,2) not null default 0 check (rateio_indireto >= 0),
  excluir_rateio  boolean not null default false,
  instrumento_id  uuid references public.instrumentos(id),
  observacao      text,
  criado_por      uuid default auth.uid() references auth.users(id),
  criado_em       timestamptz not null default now(),
  check (rateio_indireto < valor_mensal)
);
comment on table public.contrato_repasses is
  'Repasse mensal do contrato por vigência. Base do desconto = valor mensal, menos o rateio de custos indiretos da administração central quando o contrato manda excluir.';

create function public.repasse_ao_gravar()
returns trigger language plpgsql set search_path = public as $$
begin
  if exists (
    select 1 from public.contrato_repasses r
     where r.contrato_id = new.contrato_id and r.id <> new.id
       and daterange(r.vigencia_inicio, r.vigencia_fim, '[]') && daterange(new.vigencia_inicio, new.vigencia_fim, '[]')
  ) then
    raise exception 'Já existe repasse cadastrado para parte desse período. Encerre a vigência anterior antes.';
  end if;
  return new;
end;
$$;
create trigger trg_repasse before insert or update on public.contrato_repasses
  for each row execute function public.repasse_ao_gravar();

create function public.base_desconto(p_contrato uuid, p_competencia date)
returns numeric language sql stable security definer set search_path = public as $$
  select valor_mensal - case when excluir_rateio then rateio_indireto else 0 end
    from public.contrato_repasses
   where contrato_id = p_contrato and vigencia_inicio <= p_competencia
     and (vigencia_fim is null or vigencia_fim >= p_competencia)
   limit 1;
$$;

-- ---------------------------------------------------------------------
-- 3. Apontamentos e eventos
-- ---------------------------------------------------------------------
create table public.apontamentos (
  id                uuid primary key default gen_random_uuid(),
  contrato_id       uuid not null references public.contratos(id),
  trimestre_id      uuid not null references public.trimestres(id),
  versao_trimestre  int  not null,
  numero_parecer    text,
  origem            public.origem_apontamento not null,
  indicador_id      uuid references public.indicadores(id),
  competencia       date,                      -- mês (IGQ e indicador); nulo na produção trimestral
  ano               int  not null,
  trimestre         int  not null check (trimestre between 1 and 4),
  descricao         text not null,
  percentual        numeric(9,4) not null check (percentual > 0),
  meses_base        date[] not null,           -- meses do repasse que compõem a base
  base_total        numeric(14,2),             -- soma das bases mensais (nulo se faltar repasse)
  valor_calculado   numeric(14,2),
  valor_final       numeric(14,2),
  memoria           jsonb not null default '{}'::jsonb,
  compensavel       boolean not null default false,
  compensar_ate     int,                       -- último trimestre (do mesmo ano) para compensar
  status            public.status_desconto not null default 'apontado',
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now()
);
create unique index apontamentos_unico on public.apontamentos
  (trimestre_id, versao_trimestre, origem, coalesce(indicador_id, '00000000-0000-0000-0000-000000000000'::uuid),
   coalesce(competencia, '1900-01-01'::date));
create index apontamentos_contrato on public.apontamentos (contrato_id, ano, trimestre);
comment on table public.apontamentos is
  'Apontamento de desconto gerado do parecer CTAI validado. Só muda pelas funções de fluxo.';

create table public.apontamento_eventos (
  id                    uuid primary key default gen_random_uuid(),
  apontamento_id        uuid not null references public.apontamentos(id) on delete cascade,
  tipo                  public.tipo_evento_desconto not null,
  data                  date,
  documento_sei         text,
  decisao               public.decisao_desconto,
  valor_resultante      numeric(14,2),
  competencia_aplicacao date,
  observacao            text,
  status_depois         public.status_desconto not null,
  autor                 uuid default auth.uid() references auth.users(id),
  criado_em             timestamptz not null default now()
);
create index apontamento_eventos_ap on public.apontamento_eventos (apontamento_id, criado_em);

-- Registro de cada geração (inclusive as que não tiveram desconto), para não gerar duas vezes.
create table public.geracoes_apontamentos (
  trimestre_id     uuid not null references public.trimestres(id) on delete cascade,
  versao_trimestre int  not null,
  quantidade       int  not null,
  gerado_por       uuid default auth.uid() references auth.users(id),
  gerado_em        timestamptz not null default now(),
  primary key (trimestre_id, versao_trimestre)
);

-- ---------------------------------------------------------------------
-- 4. Leitura do trimestre validado (fotografia da última validação)
-- ---------------------------------------------------------------------
create function public.pode_descontar()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_acesso('descontos', 'edicao');
$$;

-- Produção valorada do trimestre validado, por indicador.
create function public.producao_validada(p_trimestre uuid)
returns table (indicador_id uuid, nome text, meses int, meta numeric, total numeric, percentual numeric,
               pago numeric, maximo numeric, desconto numeric, alvo numeric, faixas jsonb, urgencia boolean,
               excedente numeric, meses_quadro date[])
language sql stable security definer set search_path = public as $$
  with v as (
    select resultados from public.trimestre_versoes
     where trimestre_id = p_trimestre and public.tem_algum_acesso() order by versao desc limit 1
  ),
  r as (
    select x.competencia, x.valor, x.situacao, qi.indicador_id, qi.meta_mensal, qi.faixas_repasse, qi.urgencia_emergencia,
           i.nome_curto
      from v cross join lateral jsonb_to_recordset(v.resultados) as x(competencia date, quadro_item_id uuid, valor numeric, situacao text)
      join public.quadro_itens qi on qi.id = x.quadro_item_id
      join public.indicadores i on i.id = qi.indicador_id
     where i.categoria = 'quantitativo' and qi.valorado
  ),
  s as (
    select indicador_id, min(nome_curto) as nome,
           count(*) filter (where situacao <> 'suspenso')::int as meses,
           sum(meta_mensal) filter (where situacao <> 'suspenso') as meta,
           coalesce(sum(case when situacao = 'apurado' then valor else 0 end) filter (where situacao <> 'suspenso'), 0) as total,
           (array_agg(faixas_repasse order by competencia desc))[1] as faixas,
           bool_or(urgencia_emergencia) as urgencia,
           array_agg(competencia order by competencia) as meses_quadro
      from r group by indicador_id
  )
  select s.indicador_id, s.nome, s.meses, s.meta, s.total,
         case when s.meta > 0 then round(s.total / s.meta * 100, 2) end,
         public.valor_faixas(s.faixas, case when s.meta > 0 then round(s.total / s.meta * 100, 2) end),
         public.maximo_faixas(s.faixas),
         public.maximo_faixas(s.faixas) - coalesce(public.valor_faixas(s.faixas, case when s.meta > 0 then round(s.total / s.meta * 100, 2) end), public.maximo_faixas(s.faixas)),
         (select min((f ->> 'de')::numeric) from jsonb_array_elements(s.faixas) f
           where (f ->> 'pontos')::numeric = public.maximo_faixas(s.faixas) and f ->> 'de' is not null),
         s.faixas, s.urgencia,
         case when not s.urgencia and s.meta > 0 then greatest(0, floor(s.total - s.meta * 1.15)) else 0 end,
         s.meses_quadro
    from s;
$$;

-- ---------------------------------------------------------------------
-- 5. Compensação de produção (art. 15-A)
--    O excedente (acima de 115% da meta, fora urgência e emergência) dos
--    dois trimestres seguintes, no mesmo ano, completa a produção que
--    faltou para a faixa cheia. Usa primeiro no apontamento mais antigo.
-- ---------------------------------------------------------------------
create function public.aplicar_compensacoes(p_contrato uuid, p_ano int)
returns int language plpgsql security definer set search_path = public as $$
declare
  a record; p record; t record; saldo numeric; precisa numeric; usado numeric; novo_pct numeric; novo_desc numeric;
  novo_valor numeric; n int := 0;
begin
  create temp table if not exists _saldo (indicador_id uuid, trimestre int, sobra numeric) on commit drop;
  delete from _saldo;
  -- excedente de cada trimestre validado do ano, por linha de produção
  for t in
    select tr.id, tr.trimestre from public.trimestres tr
     where tr.contrato_id = p_contrato and tr.ano = p_ano and tr.versao >= 1
  loop
    insert into _saldo select pv.indicador_id, t.trimestre, pv.excedente from public.producao_validada(t.id) pv where pv.excedente > 0;
  end loop;

  for a in
    select * from public.apontamentos
     where contrato_id = p_contrato and ano = p_ano and origem = 'producao' and compensavel
       and status in ('apontado', 'notificado', 'em_defesa', 'defesa_decidida', 'em_recurso', 'recurso_decidido')
       and versao_trimestre = (select max(x.versao_trimestre) from public.apontamentos x where x.trimestre_id = apontamentos.trimestre_id)
     order by trimestre, criado_em
  loop
    select * into p from public.producao_validada(a.trimestre_id) pv where pv.indicador_id = a.indicador_id;
    if not found or p.alvo is null then continue; end if;
    precisa := ceil(p.meta * p.alvo / 100 - p.total);
    if precisa <= 0 then continue; end if;
    usado := 0;
    for t in select trimestre, sobra from _saldo
              where indicador_id = a.indicador_id and trimestre > a.trimestre and trimestre <= a.compensar_ate and sobra > 0
              order by trimestre loop
      exit when usado >= precisa;
      saldo := least(t.sobra, precisa - usado);
      usado := usado + saldo;
      update _saldo set sobra = sobra - saldo where indicador_id = a.indicador_id and trimestre = t.trimestre;
    end loop;
    if usado = 0 then continue; end if;
    novo_pct := round((p.total + usado) / p.meta * 100, 2);
    novo_desc := p.maximo - coalesce(public.valor_faixas(p.faixas, novo_pct), p.maximo);
    novo_valor := case when a.base_total is null then null else round(a.base_total * novo_desc / 100, 2) end;
    if novo_desc < a.percentual and (a.valor_final is null or novo_valor is null or novo_valor < a.valor_final) then
      update public.apontamentos
         set valor_final = case when novo_desc = 0 then 0 else least(coalesce(valor_final, novo_valor), novo_valor) end,
             status = case when novo_desc = 0 then 'compensado'::public.status_desconto else status end,
             memoria = memoria || jsonb_build_object('compensacao', jsonb_build_object(
               'excedente_usado', usado, 'percentual_ajustado', novo_pct, 'desconto_ajustado', novo_desc)),
             atualizado_em = now()
       where id = a.id;
      insert into public.apontamento_eventos (apontamento_id, tipo, data, valor_resultante, observacao, status_depois)
      values (a.id, 'compensacao', current_date, case when novo_desc = 0 then 0 else novo_valor end,
              format('Compensação (art. 15-A): %s unidade(s) de produção excedente dos trimestres seguintes. Produção ajustada: %s%% da meta; desconto passa de %s para %s ponto(s) percentual(is).',
                     usado, replace(novo_pct::text, '.', ','), replace(a.percentual::text, '.', ','), replace(novo_desc::text, '.', ',')),
              case when novo_desc = 0 then 'compensado'::public.status_desconto else a.status end);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Geração dos apontamentos a partir do parecer validado
-- ---------------------------------------------------------------------
create function public.gerar_apontamentos(p_trimestre uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  t public.trimestres; v int; n int := 0; p record; g record; base numeric; meses date[]; ap uuid; m date; antigo record;
  falta boolean; total_base numeric;
begin
  if not public.pode_descontar() then raise exception 'Apenas quem tem edição em Descontos gera apontamentos.'; end if;
  select * into t from public.trimestres where id = p_trimestre;
  if not found then raise exception 'Trimestre não encontrado.'; end if;
  select max(versao) into v from public.trimestre_versoes where trimestre_id = p_trimestre;
  if v is null then raise exception 'O trimestre ainda não foi validado pela CTAI.'; end if;
  if exists (select 1 from public.geracoes_apontamentos where trimestre_id = p_trimestre and versao_trimestre = v) then
    return 0;
  end if;

  -- parecer retificado: o que ainda não andou é substituído; o que já andou recebe aviso
  for antigo in select * from public.apontamentos where trimestre_id = p_trimestre and versao_trimestre < v loop
    if antigo.status = 'apontado' then
      update public.apontamentos set status = 'cancelado', atualizado_em = now() where id = antigo.id;
      insert into public.apontamento_eventos (apontamento_id, tipo, data, observacao, status_depois)
      values (antigo.id, 'retificacao', current_date, format('Substituído pelos apontamentos da versão %s do parecer (retificação).', v), 'cancelado');
    elsif antigo.status not in ('cancelado', 'sem_desconto', 'compensado') then
      insert into public.apontamento_eventos (apontamento_id, tipo, data, observacao, status_depois)
      values (antigo.id, 'retificacao', current_date,
              format('O parecer foi retificado (versão %s). Este apontamento já estava em andamento: confira se o valor continua valendo e, se não, cancele com justificativa.', v),
              antigo.status);
    end if;
  end loop;

  -- a) produção valorada, por trimestre
  for p in select * from public.producao_validada(p_trimestre) where desconto > 0 loop
    meses := p.meses_quadro;
    total_base := 0; falta := false;
    foreach m in array meses loop
      base := public.base_desconto(t.contrato_id, m);
      if base is null then falta := true; else total_base := total_base + base; end if;
    end loop;
    insert into public.apontamentos (contrato_id, trimestre_id, versao_trimestre, numero_parecer, origem, indicador_id, ano, trimestre,
                                     descricao, percentual, meses_base, base_total, valor_calculado, valor_final, memoria, compensavel, compensar_ate)
    values (t.contrato_id, p_trimestre, v, t.numero_parecer, 'producao', p.indicador_id, t.ano, t.trimestre,
            format('%s: %s%% da meta no trimestre', p.nome, replace(p.percentual::text, '.', ',')),
            p.desconto, meses, case when falta then null else total_base end,
            case when falta then null else round(total_base * p.desconto / 100, 2) end,
            case when falta then null else round(total_base * p.desconto / 100, 2) end,
            jsonb_build_object('meta', p.meta, 'producao', p.total, 'percentual', p.percentual, 'pago', p.pago, 'maximo', p.maximo,
                               'faixa_cheia_a_partir_de', p.alvo, 'urgencia_emergencia', p.urgencia, 'meses_na_conta', p.meses),
            not p.urgencia and t.trimestre < 4, case when not p.urgencia and t.trimestre < 4 then least(t.trimestre + 2, 4) end)
    returning id into ap;
    insert into public.apontamento_eventos (apontamento_id, tipo, data, documento_sei, valor_resultante, observacao, status_depois)
    values (ap, 'geracao', current_date, t.numero_parecer, case when falta then null else round(total_base * p.desconto / 100, 2) end,
            case when falta then 'Sem repasse cadastrado para algum mês: o valor em R$ fica pendente.' end, 'apontado');
    n := n + 1;
  end loop;

  -- b) IGQ, por mês (fotografia da validação)
  for g in
    with ver as (select resultados from public.trimestre_versoes where trimestre_id = p_trimestre and versao = v),
    r as (
      select x.competencia, x.pontos, qi.quadro_id
        from ver cross join lateral jsonb_to_recordset(ver.resultados) as x(competencia date, quadro_item_id uuid, pontos numeric)
        join public.quadro_itens qi on qi.id = x.quadro_item_id
        join public.indicadores i on i.id = qi.indicador_id
       where i.categoria = 'igq'
    )
    select r.competencia, sum(coalesce(r.pontos, 0)) as pontos, q.tabela_igq
      from r join public.contrato_quadros q on q.id = r.quadro_id and q.regime = 'igq'
     group by r.competencia, q.tabela_igq
  loop
    if public.maximo_faixas(g.tabela_igq) - coalesce(public.valor_faixas(g.tabela_igq, g.pontos), 0) <= 0 then continue; end if;
    base := public.base_desconto(t.contrato_id, g.competencia);
    insert into public.apontamentos (contrato_id, trimestre_id, versao_trimestre, numero_parecer, origem, competencia, ano, trimestre,
                                     descricao, percentual, meses_base, base_total, valor_calculado, valor_final, memoria)
    values (t.contrato_id, p_trimestre, v, t.numero_parecer, 'igq', g.competencia, t.ano, t.trimestre,
            format('IGQ de %s: %s pontos', to_char(g.competencia, 'MM/YYYY'), replace(g.pontos::text, '.', ',')),
            public.maximo_faixas(g.tabela_igq) - coalesce(public.valor_faixas(g.tabela_igq, g.pontos), 0), array[g.competencia], base,
            round(base * (public.maximo_faixas(g.tabela_igq) - coalesce(public.valor_faixas(g.tabela_igq, g.pontos), 0)) / 100, 2),
            round(base * (public.maximo_faixas(g.tabela_igq) - coalesce(public.valor_faixas(g.tabela_igq, g.pontos), 0)) / 100, 2),
            jsonb_build_object('pontos', g.pontos, 'pago', coalesce(public.valor_faixas(g.tabela_igq, g.pontos), 0), 'maximo', public.maximo_faixas(g.tabela_igq)))
    returning id into ap;
    insert into public.apontamento_eventos (apontamento_id, tipo, data, documento_sei, valor_resultante, observacao, status_depois)
    values (ap, 'geracao', current_date, t.numero_parecer, round(base * (public.maximo_faixas(g.tabela_igq) - coalesce(public.valor_faixas(g.tabela_igq, g.pontos), 0)) / 100, 2),
            case when base is null then 'Sem repasse cadastrado para o mês: o valor em R$ fica pendente.' end, 'apontado');
    n := n + 1;
  end loop;

  -- c) modelo anterior: indicador não cumprido no mês, com % de desconto próprio
  for g in
    with ver as (select resultados from public.trimestre_versoes where trimestre_id = p_trimestre and versao = v)
    select x.competencia, qi.indicador_id, qi.desconto_percentual, i.nome_curto, bool_or(x.situacao = 'impossibilitado') as imp
      from ver cross join lateral jsonb_to_recordset(ver.resultados) as x(competencia date, quadro_item_id uuid, situacao text, cumprida boolean)
      join public.quadro_itens qi on qi.id = x.quadro_item_id
      join public.indicadores i on i.id = qi.indicador_id
     where i.categoria = 'por_indicador' and x.cumprida is false and coalesce(qi.desconto_percentual, 0) > 0
     group by x.competencia, qi.indicador_id, qi.desconto_percentual, i.nome_curto
  loop
    base := public.base_desconto(t.contrato_id, g.competencia);
    insert into public.apontamentos (contrato_id, trimestre_id, versao_trimestre, numero_parecer, origem, indicador_id, competencia, ano, trimestre,
                                     descricao, percentual, meses_base, base_total, valor_calculado, valor_final, memoria)
    values (t.contrato_id, p_trimestre, v, t.numero_parecer, 'indicador', g.indicador_id, g.competencia, t.ano, t.trimestre,
            format('%s em %s: %s', g.nome_curto, to_char(g.competencia, 'MM/YYYY'), case when g.imp then 'impossibilitado de análise' else 'meta não cumprida' end),
            g.desconto_percentual, array[g.competencia], base, round(base * g.desconto_percentual / 100, 2), round(base * g.desconto_percentual / 100, 2),
            jsonb_build_object('impossibilitado', g.imp))
    returning id into ap;
    insert into public.apontamento_eventos (apontamento_id, tipo, data, documento_sei, valor_resultante, observacao, status_depois)
    values (ap, 'geracao', current_date, t.numero_parecer, round(base * g.desconto_percentual / 100, 2),
            case when base is null then 'Sem repasse cadastrado para o mês: o valor em R$ fica pendente.' end, 'apontado');
    n := n + 1;
  end loop;

  insert into public.geracoes_apontamentos (trimestre_id, versao_trimestre, quantidade) values (p_trimestre, v, n);
  perform public.aplicar_compensacoes(t.contrato_id, t.ano);
  return n;
end;
$$;

-- Recalcula o valor em R$ dos apontamentos ainda não notificados (ex.: repasse cadastrado depois).
create function public.recalcular_valores(p_contrato uuid)
returns int language plpgsql security definer set search_path = public as $$
declare a record; total numeric; b numeric; m date; falta boolean; n int := 0; novo numeric;
begin
  if not public.pode_descontar() then raise exception 'Apenas quem tem edição em Descontos recalcula valores.'; end if;
  for a in select * from public.apontamentos where contrato_id = p_contrato and status = 'apontado' loop
    total := 0; falta := false;
    foreach m in array a.meses_base loop
      b := public.base_desconto(p_contrato, m);
      if b is null then falta := true; else total := total + b; end if;
    end loop;
    if falta then continue; end if;
    novo := round(total * coalesce((a.memoria #>> '{compensacao,desconto_ajustado}')::numeric, a.percentual) / 100, 2);
    if a.base_total is distinct from total or a.valor_final is distinct from novo then
      update public.apontamentos
         set base_total = total, valor_calculado = round(total * a.percentual / 100, 2), valor_final = novo, atualizado_em = now()
       where id = a.id;
      insert into public.apontamento_eventos (apontamento_id, tipo, data, valor_resultante, observacao, status_depois)
      values (a.id, 'base', current_date, novo, 'Valor recalculado com o repasse cadastrado.', 'apontado');
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Fluxo do desconto
-- ---------------------------------------------------------------------
create function public.registrar_evento_desconto(
  p_apontamento uuid, p_tipo public.tipo_evento_desconto, p_data date, p_documento_sei text default null,
  p_decisao public.decisao_desconto default null, p_valor numeric default null, p_competencia date default null,
  p_observacao text default null)
returns public.status_desconto language plpgsql security definer set search_path = public as $$
declare a public.apontamentos; novo public.status_desconto; valor numeric; sei text := nullif(btrim(coalesce(p_documento_sei, '')), '');
begin
  if not public.pode_descontar() then raise exception 'Apenas quem tem edição em Descontos registra etapas.'; end if;
  select * into a from public.apontamentos where id = p_apontamento for update;
  if not found then raise exception 'Apontamento não encontrado.'; end if;
  if a.status in ('aplicado', 'compensado', 'sem_desconto', 'cancelado') then
    raise exception 'Este apontamento já está encerrado (%).', a.status;
  end if;
  if p_data is null then raise exception 'Informe a data.'; end if;
  if p_data > current_date then raise exception 'A data não pode ser futura.'; end if;
  valor := a.valor_final;

  case p_tipo
    when 'notificacao' then
      if a.status <> 'apontado' then raise exception 'A notificação vem logo depois do apontamento.'; end if;
      if a.valor_final is null then raise exception 'Cadastre o repasse do contrato para calcular o valor antes de notificar.'; end if;
      if sei is null then raise exception 'Informe o número do documento SEI da notificação.'; end if;
      novo := 'notificado';
    when 'defesa' then
      if a.status <> 'notificado' then raise exception 'A defesa só é registrada depois da notificação.'; end if;
      novo := 'em_defesa';
    when 'decisao_defesa', 'decisao_recurso' then
      if (p_tipo = 'decisao_defesa' and a.status <> 'em_defesa') or (p_tipo = 'decisao_recurso' and a.status <> 'em_recurso') then
        raise exception 'Não há % aguardando decisão.', case when p_tipo = 'decisao_defesa' then 'defesa' else 'recurso' end;
      end if;
      if p_decisao is null then raise exception 'Informe a decisão.'; end if;
      if sei is null then raise exception 'Informe o número do documento SEI da decisão.'; end if;
      if p_decisao = 'deferido' then
        valor := 0; novo := 'sem_desconto';
      elsif p_decisao = 'parcialmente_deferido' then
        if p_valor is null or p_valor <= 0 or p_valor >= a.valor_final then
          raise exception 'No deferimento parcial, informe o novo valor (maior que zero e menor que R$ %).', a.valor_final;
        end if;
        valor := round(p_valor, 2);
        novo := case when p_tipo = 'decisao_defesa' then 'defesa_decidida' else 'recurso_decidido' end;
      else
        novo := case when p_tipo = 'decisao_defesa' then 'defesa_decidida' else 'recurso_decidido' end;
      end if;
    when 'recurso' then
      if a.status <> 'defesa_decidida' then raise exception 'O recurso hierárquico vem depois da decisão da defesa.'; end if;
      novo := 'em_recurso';
    when 'aplicacao' then
      if a.status not in ('notificado', 'defesa_decidida', 'recurso_decidido') then
        raise exception 'Só se aplica o desconto depois da notificação (e das decisões, se houve defesa ou recurso).';
      end if;
      if a.status = 'notificado' and btrim(coalesce(p_observacao, '')) = '' then
        raise exception 'Sem defesa registrada: informe na observação que o prazo de defesa terminou.';
      end if;
      if p_competencia is null then raise exception 'Informe o mês do repasse em que o desconto foi aplicado.'; end if;
      if sei is null then raise exception 'Informe o número do documento SEI da aplicação.'; end if;
      novo := 'aplicado';
    when 'cancelamento' then
      if length(btrim(coalesce(p_observacao, ''))) < 10 then raise exception 'Explique o motivo do cancelamento (pelo menos 10 caracteres).'; end if;
      valor := 0; novo := 'cancelado';
    else
      raise exception 'Esta etapa é registrada pelo próprio sistema.';
  end case;

  update public.apontamentos set status = novo, valor_final = valor, atualizado_em = now() where id = a.id;
  insert into public.apontamento_eventos (apontamento_id, tipo, data, documento_sei, decisao, valor_resultante, competencia_aplicacao, observacao, status_depois)
  values (a.id, p_tipo, p_data, sei, p_decisao, valor, case when p_competencia is null then null else date_trunc('month', p_competencia)::date end,
          nullif(btrim(coalesce(p_observacao, '')), ''), novo);
  return novo;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Auditoria e segurança
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['contrato_repasses', 'apontamentos', 'apontamento_eventos'] loop
    execute format(
      'create trigger trg_auditoria after insert or update or delete on public.%I
         for each row execute function public.registrar_auditoria()', t);
  end loop;
end;
$$;

alter table public.contrato_repasses   enable row level security;
alter table public.apontamentos        enable row level security;
alter table public.apontamento_eventos enable row level security;
alter table public.geracoes_apontamentos enable row level security;
revoke all on public.contrato_repasses, public.apontamentos, public.apontamento_eventos, public.geracoes_apontamentos from anon;
create policy geracoes_ler on public.geracoes_apontamentos for select to authenticated using ((select public.tem_algum_acesso()));
revoke insert, update, delete, truncate on public.geracoes_apontamentos from authenticated;

create policy repasses_ler on public.contrato_repasses for select to authenticated using ((select public.tem_algum_acesso()));
create policy repasses_incluir on public.contrato_repasses for insert to authenticated with check ((select public.pode_descontar()));
create policy repasses_alterar on public.contrato_repasses for update to authenticated
  using ((select public.pode_descontar())) with check ((select public.pode_descontar()));
create policy repasses_excluir on public.contrato_repasses for delete to authenticated using ((select public.pode_descontar()));
revoke insert, update on public.contrato_repasses from authenticated;
grant insert (contrato_id, vigencia_inicio, vigencia_fim, valor_mensal, rateio_indireto, excluir_rateio, instrumento_id, observacao)
  on public.contrato_repasses to authenticated;
grant update (vigencia_fim, valor_mensal, rateio_indireto, excluir_rateio, instrumento_id, observacao) on public.contrato_repasses to authenticated;

create policy apontamentos_ler on public.apontamentos for select to authenticated using ((select public.tem_algum_acesso()));
create policy eventos_ler on public.apontamento_eventos for select to authenticated using ((select public.tem_algum_acesso()));
revoke insert, update, delete, truncate on public.apontamentos, public.apontamento_eventos from authenticated;

revoke execute on function public.repasse_ao_gravar() from public, anon, authenticated;
revoke execute on function public.aplicar_compensacoes(uuid, int) from public, anon, authenticated;
revoke execute on function public.producao_validada(uuid) from public, anon;
revoke execute on function public.base_desconto(uuid, date) from public, anon;
revoke execute on function public.gerar_apontamentos(uuid) from public, anon;
revoke execute on function public.recalcular_valores(uuid) from public, anon;
revoke execute on function public.registrar_evento_desconto(uuid, public.tipo_evento_desconto, date, text, public.decisao_desconto, numeric, date, text) from public, anon;
grant execute on function public.producao_validada(uuid), public.base_desconto(uuid, date), public.gerar_apontamentos(uuid),
  public.recalcular_valores(uuid),
  public.registrar_evento_desconto(uuid, public.tipo_evento_desconto, date, text, public.decisao_desconto, numeric, date, text)
  to authenticated;

commit;
