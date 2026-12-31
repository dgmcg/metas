-- =====================================================================
-- Sistema de Metas dos Contratos de Gestão · DGMCG/SES-PE
-- Fase 2 · Catálogo de indicadores e fichas técnicas
--
--   grupos, indicadores, versões da ficha técnica, metas e pontuação
--   (faixas, tudo ou nada, envio de relatório), aprovação dupla
--   (Gerente de Processos + Coordenação de Modelagem Técnica) e histórico.
--
-- Pré-requisito: 001_fundacao.sql já rodado.
-- Como usar: Supabase > SQL Editor > New query > colar este arquivo > Run.
-- O arquivo roda inteiro ou não roda nada.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Tipos
-- ---------------------------------------------------------------------
create type public.funcao_aprovacao as enum ('gerente_processos', 'coordenacao_modelagem');
create type public.status_ficha as enum ('rascunho', 'em_aprovacao', 'aprovada', 'substituida');
create type public.categoria_indicador as enum ('igq', 'quantitativo', 'por_indicador');
create type public.polaridade_indicador as enum ('menor_melhor', 'maior_melhor', 'nao_se_aplica');
create type public.tipo_regra as enum ('faixas', 'tudo_ou_nada', 'envio');
create type public.decisao_aprovacao as enum ('aprovada', 'devolvida');

-- ---------------------------------------------------------------------
-- 2. Quem aprova fichas técnicas
-- ---------------------------------------------------------------------
create table public.funcoes_aprovacao (
  usuario_id uuid not null references public.usuarios (id) on delete cascade,
  funcao     public.funcao_aprovacao not null,
  primary key (usuario_id, funcao)
);
comment on table public.funcoes_aprovacao is
  'Quem responde por cada função de aprovação. Toda ficha precisa da aprovação das duas funções, por pessoas diferentes.';

create function public.tem_funcao(p_funcao public.funcao_aprovacao)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.funcoes_aprovacao f join public.usuarios u on u.id = f.usuario_id
    where f.usuario_id = auth.uid() and f.funcao = p_funcao and u.ativo
  );
$$;

-- O perfil do usuário logado passa a trazer também as funções de aprovação.
create or replace function public.meu_perfil()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', u.id, 'nome', u.nome, 'email', u.email, 'matricula', u.matricula,
    'ativo', u.ativo, 'deve_trocar_senha', u.deve_trocar_senha,
    'acessos', coalesce(
      (select jsonb_object_agg(a.area, a.nivel) from public.acessos a where a.usuario_id = u.id),
      '{}'::jsonb),
    'funcoes', coalesce(
      (select jsonb_agg(f.funcao order by f.funcao) from public.funcoes_aprovacao f where f.usuario_id = u.id),
      '[]'::jsonb)
  )
  from public.usuarios u
  where u.id = auth.uid();
$$;

-- Nomes de quem criou, enviou ou aprovou fichas (a tabela de usuários só é aberta ao admin).
create function public.nomes_usuarios(p_ids uuid[])
returns table (id uuid, nome text) language sql stable security definer set search_path = public as $$
  select u.id, coalesce(nullif(u.nome, ''), u.email)
  from public.usuarios u
  where u.id = any (p_ids) and public.tem_algum_acesso();
$$;

-- Quem responde por cada função (para a tela mostrar de quem se espera a aprovação).
create function public.aprovadores()
returns table (funcao public.funcao_aprovacao, usuario_id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select f.funcao, u.id, coalesce(nullif(u.nome, ''), u.email)
  from public.funcoes_aprovacao f join public.usuarios u on u.id = f.usuario_id
  where u.ativo and public.tem_algum_acesso()
  order by f.funcao, 3;
$$;

create function public.pode_editar_modelagem()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_acesso('modelagem', 'edicao');
$$;

-- ---------------------------------------------------------------------
-- 3. Grupos e indicadores
-- ---------------------------------------------------------------------
create table public.grupos_indicador (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null unique,
  ordem         int not null default 0,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.grupos_indicador is 'Grupos do quadro de indicadores (ex.: Qualidade da assistência à saúde).';

create sequence public.indicador_codigo_seq;

create table public.indicadores (
  id            uuid primary key default gen_random_uuid(),
  codigo        text not null unique default ('IND-' || lpad(nextval('public.indicador_codigo_seq')::text, 3, '0')),
  nome_curto    text not null,
  grupo_id      uuid references public.grupos_indicador (id),
  categoria     public.categoria_indicador not null default 'igq',
  ordem         int not null default 0,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.indicadores is 'Catálogo único: cada indicador existe uma vez e tem várias versões de ficha técnica.';
comment on column public.indicadores.categoria is
  'igq = compõe o Índice Global de Qualidade; quantitativo = meta de produção; por_indicador = modelo anterior (desconto por indicador).';

-- ---------------------------------------------------------------------
-- 4. Versões da ficha técnica
-- ---------------------------------------------------------------------
create table public.ficha_versoes (
  id                uuid primary key default gen_random_uuid(),
  indicador_id      uuid not null references public.indicadores (id) on delete cascade,
  versao            int not null,
  status            public.status_ficha not null default 'rascunho',
  rodada            int not null default 0,
  -- conteúdo da ficha
  nome              text not null default '',
  objetivo          text not null default '',
  conceituacao      text not null default '',
  importancia       text not null default '',
  metodo_calculo    text not null default '',
  numerador         text not null default '',
  denominador       text not null default '',
  unidade_medida    text not null default '',
  casas_decimais    int not null default 2 check (casas_decimais between 0 and 4),
  polaridade        public.polaridade_indicador,
  periodicidade     text not null default 'Mensal',
  fonte_dados       text not null default '',
  fonte_verificacao text not null default '',
  observacoes       text not null default '',
  referencia_meta   text not null default '',
  referencias       text not null default '',
  tipos_servico     uuid[] not null default '{}',
  -- controle
  origem            text,
  motivo_alteracao  text,
  nota_interna      text,
  criado_por        uuid references public.usuarios (id),
  criado_em         timestamptz not null default now(),
  atualizado_por    uuid references public.usuarios (id),
  atualizado_em     timestamptz not null default now(),
  enviado_por       uuid references public.usuarios (id),
  enviado_em        timestamptz,
  aprovado_em       timestamptz,
  unique (indicador_id, versao)
);
comment on table public.ficha_versoes is
  'Cada versão da ficha técnica. Só o rascunho pode ser editado; versão aprovada fica congelada para sempre.';
comment on column public.ficha_versoes.rodada is 'Quantas vezes esta versão já foi enviada para aprovação.';
comment on column public.ficha_versoes.nota_interna is 'Anotação de trabalho da equipe. Não sai no anexo técnico.';

-- No máximo uma versão aberta (rascunho ou em aprovação) por indicador.
create unique index ficha_versoes_uma_aberta
  on public.ficha_versoes (indicador_id) where status in ('rascunho', 'em_aprovacao');

create table public.ficha_componentes (
  id          uuid primary key default gen_random_uuid(),
  versao_id   uuid not null references public.ficha_versoes (id) on delete cascade,
  ordem       int not null default 1,
  rotulo      text not null default '',
  tipo_regra  public.tipo_regra not null,
  operador    text check (operador in ('<=', '<', '>=', '>', '=')),
  valor       numeric,
  faixas      jsonb not null default '[]'::jsonb check (jsonb_typeof(faixas) = 'array'),
  pontos_max  numeric(6, 2),
  meta_texto  text not null default ''
);
comment on table public.ficha_componentes is
  'Meta e pontuação. Quase toda ficha tem um componente; algumas têm vários (ex.: LPP Grupo A e Grupo B; mortalidade ASA 1 a 4).';
comment on column public.ficha_componentes.faixas is
  'Lista de faixas: [{"de": 1.66, "inclui_de": false, "ate": 4.76, "inclui_ate": true, "pontos": 3}]. de/ate nulos = sem limite.';
create index ficha_componentes_versao_idx on public.ficha_componentes (versao_id, ordem);

create table public.ficha_aprovacoes (
  id          uuid primary key default gen_random_uuid(),
  versao_id   uuid not null references public.ficha_versoes (id) on delete cascade,
  rodada      int not null,
  funcao      public.funcao_aprovacao not null,
  usuario_id  uuid not null references public.usuarios (id),
  decisao     public.decisao_aprovacao not null,
  comentario  text,
  momento     timestamptz not null default now(),
  unique (versao_id, rodada, funcao)
);
comment on table public.ficha_aprovacoes is 'Decisões de aprovação ou devolução, por rodada. Só as funções de servidor escrevem aqui.';

-- ---------------------------------------------------------------------
-- 5. Regras automáticas das versões
-- ---------------------------------------------------------------------
create trigger trg_grupos_atualizado before update on public.grupos_indicador
  for each row execute function public.tocar_atualizado_em();
create trigger trg_indicadores_atualizado before update on public.indicadores
  for each row execute function public.tocar_atualizado_em();

-- Indicador novo sem ordem definida vai para o fim do seu grupo.
create function public.indicador_ao_incluir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.ordem, 0) = 0 then
    select coalesce(max(ordem), 0) + 1 into new.ordem from public.indicadores
     where grupo_id is not distinct from new.grupo_id;
  end if;
  return new;
end;
$$;
create trigger trg_indicador_ao_incluir before insert on public.indicadores
  for each row execute function public.indicador_ao_incluir();

-- Nova versão: número sequencial, começa como rascunho, registra quem criou.
create function public.ficha_ao_incluir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select coalesce(max(versao), 0) + 1 into new.versao from public.ficha_versoes where indicador_id = new.indicador_id;
  new.status := 'rascunho';
  new.rodada := 0;
  new.criado_por := auth.uid();
  new.criado_em := now();
  new.atualizado_por := auth.uid();
  new.atualizado_em := now();
  new.enviado_por := null;
  new.enviado_em := null;
  new.aprovado_em := null;
  return new;
end;
$$;
create trigger trg_ficha_ao_incluir before insert on public.ficha_versoes
  for each row execute function public.ficha_ao_incluir();

-- Conteúdo só muda em rascunho. Vale também para as funções do próprio sistema.
create function public.ficha_ao_alterar()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  controle text[] := array['status', 'rodada', 'enviado_por', 'enviado_em', 'aprovado_em', 'atualizado_por', 'atualizado_em'];
begin
  if new.indicador_id <> old.indicador_id or new.versao <> old.versao then
    raise exception 'O indicador e o número da versão não podem ser alterados.';
  end if;
  if (to_jsonb(new) - controle) is distinct from (to_jsonb(old) - controle) then
    if old.status <> 'rascunho' then
      raise exception 'Esta versão não está em rascunho (situação: %). Para mudar a ficha, crie uma nova versão.', old.status;
    end if;
    new.atualizado_por := auth.uid();
    new.atualizado_em := now();
  end if;
  return new;
end;
$$;
create trigger trg_ficha_ao_alterar before update on public.ficha_versoes
  for each row execute function public.ficha_ao_alterar();

create function public.ficha_ao_excluir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status <> 'rascunho' then
    raise exception 'Só rascunhos podem ser excluídos. Versões enviadas ou aprovadas ficam no histórico.';
  end if;
  return old;
end;
$$;
create trigger trg_ficha_ao_excluir before delete on public.ficha_versoes
  for each row execute function public.ficha_ao_excluir();

-- Componentes só mudam se a versão estiver em rascunho.
create function public.componente_ao_mudar()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status public.status_ficha; v_id uuid;
begin
  v_id := case when tg_op = 'DELETE' then old.versao_id else new.versao_id end;
  select status into v_status from public.ficha_versoes where id = v_id;
  -- exclusão em cascata de um rascunho apagado: a versão já não existe
  if v_status is null and tg_op = 'DELETE' then return old; end if;
  if v_status is distinct from 'rascunho' then
    raise exception 'A meta e a pontuação só podem mudar em rascunho. Crie uma nova versão.';
  end if;
  if tg_op = 'UPDATE' and new.versao_id <> old.versao_id then
    raise exception 'Um componente não pode mudar de versão.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger trg_componente_ao_mudar before insert or update or delete on public.ficha_componentes
  for each row execute function public.componente_ao_mudar();

-- ---------------------------------------------------------------------
-- 6. Pontuação: quanto vale um resultado
-- ---------------------------------------------------------------------
-- Uma faixa contém o valor?
create function public.faixa_contem(p_faixa jsonb, p_valor numeric)
returns boolean language sql immutable as $$
  select
    (p_faixa ->> 'de' is null or
      case when coalesce((p_faixa ->> 'inclui_de')::boolean, true)
           then p_valor >= (p_faixa ->> 'de')::numeric else p_valor > (p_faixa ->> 'de')::numeric end)
    and
    (p_faixa ->> 'ate' is null or
      case when coalesce((p_faixa ->> 'inclui_ate')::boolean, true)
           then p_valor <= (p_faixa ->> 'ate')::numeric else p_valor < (p_faixa ->> 'ate')::numeric end);
$$;

-- Pontos de um componente para um resultado. Para "envio", valor 1 = enviado, 0 = não enviado.
-- Resultado nulo (sem dado) = 0 ponto. Valor fora de todas as faixas = nulo (lacuna na ficha).
create function public.pontos_componente(p_comp public.ficha_componentes, p_valor numeric)
returns numeric language plpgsql immutable as $$
declare f jsonb; ok boolean;
begin
  if p_valor is null then return 0; end if;
  if p_comp.tipo_regra = 'envio' then
    return case when p_valor >= 1 then p_comp.pontos_max else 0 end;
  elsif p_comp.tipo_regra = 'tudo_ou_nada' then
    ok := case p_comp.operador
            when '<=' then p_valor <= p_comp.valor
            when '<'  then p_valor <  p_comp.valor
            when '>=' then p_valor >= p_comp.valor
            when '>'  then p_valor >  p_comp.valor
            when '='  then p_valor =  p_comp.valor
          end;
    return case when ok then p_comp.pontos_max else 0 end;
  else
    for f in select * from jsonb_array_elements(p_comp.faixas) loop
      if public.faixa_contem(f, p_valor) then
        return (f ->> 'pontos')::numeric;
      end if;
    end loop;
    return null;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Conferência da ficha antes de enviar para aprovação
-- ---------------------------------------------------------------------
create function public.problemas_ficha(p_versao uuid)
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
  v public.ficha_versoes;
  cat public.categoria_indicador;
  c public.ficha_componentes;
  f jsonb; g jsonb;
  out text[] := '{}';
  n int := 0;
  maxp numeric;
  rot text;
begin
  select * into v from public.ficha_versoes where id = p_versao;
  if not found then return array['Versão não encontrada.']; end if;
  select categoria into cat from public.indicadores where id = v.indicador_id;

  if btrim(v.nome) = '' then out := array_append(out, 'Preencha o nome do indicador.'); end if;
  if btrim(v.objetivo) = '' then out := array_append(out, 'Preencha o objetivo (especificação).'); end if;
  if btrim(v.conceituacao) = '' then out := array_append(out, 'Preencha a conceituação.'); end if;
  if btrim(v.metodo_calculo) = '' then out := array_append(out, 'Preencha o método de cálculo.'); end if;
  if btrim(v.unidade_medida) = '' then out := array_append(out, 'Informe a unidade de medida.'); end if;
  if v.polaridade is null then out := array_append(out, 'Informe se o resultado é melhor quando maior ou menor.'); end if;
  if btrim(v.fonte_verificacao) = '' then out := array_append(out, 'Informe a fonte de verificação.'); end if;
  if v.versao > 1 and btrim(coalesce(v.motivo_alteracao, '')) = '' then
    out := array_append(out, 'Explique o que mudou em relação à versão anterior.');
  end if;

  for c in select * from public.ficha_componentes where versao_id = p_versao order by ordem loop
    n := n + 1;
    rot := 'Meta ' || n || coalesce(' (' || nullif(btrim(c.rotulo), '') || ')', '');
    if cat = 'igq' and coalesce(c.pontos_max, 0) <= 0 then
      out := array_append(out, (rot || ': informe a pontuação máxima.'));
    end if;
    if btrim(c.meta_texto) = '' then out := array_append(out, (rot || ': escreva a meta como sairá no anexo.')); end if;
    if c.tipo_regra = 'tudo_ou_nada' and (c.operador is null or c.valor is null) then
      out := array_append(out, (rot || ': informe a condição da meta (ex.: ≤ 20).'));
    elsif c.tipo_regra = 'faixas' then
      if jsonb_array_length(c.faixas) = 0 then
        out := array_append(out, (rot || ': cadastre as faixas de pontuação.'));
      else
        select max((x ->> 'pontos')::numeric) into maxp from jsonb_array_elements(c.faixas) x;
        if c.pontos_max is not null and maxp is distinct from c.pontos_max then
          out := out || (rot || ': a maior faixa vale ' || coalesce(maxp::text, '?') ||
                         ' ponto(s), mas a pontuação máxima é ' || c.pontos_max || '.');
        end if;
        for f in select * from jsonb_array_elements(c.faixas) loop
          if f ->> 'pontos' is null then out := array_append(out, (rot || ': há faixa sem pontos.')); end if;
          if f ->> 'de' is not null and f ->> 'ate' is not null and (f ->> 'de')::numeric > (f ->> 'ate')::numeric then
            out := array_append(out, (rot || ': há faixa com início maior que o fim.'));
          end if;
        end loop;
        -- sobreposição: dois intervalos que compartilham algum valor
        if exists (
          select 1
          from jsonb_array_elements(c.faixas) with ordinality a(fa, ia)
          join jsonb_array_elements(c.faixas) with ordinality b(fb, ib) on ia < ib
          where (
            -- fim de A depois do início de B e fim de B depois do início de A
            (fa ->> 'ate' is null or fb ->> 'de' is null or
              (fa ->> 'ate')::numeric > (fb ->> 'de')::numeric or
              ((fa ->> 'ate')::numeric = (fb ->> 'de')::numeric
                and coalesce((fa ->> 'inclui_ate')::boolean, true) and coalesce((fb ->> 'inclui_de')::boolean, true)))
            and
            (fb ->> 'ate' is null or fa ->> 'de' is null or
              (fb ->> 'ate')::numeric > (fa ->> 'de')::numeric or
              ((fb ->> 'ate')::numeric = (fa ->> 'de')::numeric
                and coalesce((fb ->> 'inclui_ate')::boolean, true) and coalesce((fa ->> 'inclui_de')::boolean, true)))
          )
        ) then
          out := array_append(out, (rot || ': há faixas que se sobrepõem (um mesmo resultado cairia em duas faixas).'));
        end if;
      end if;
    end if;
  end loop;

  if cat = 'igq' and n = 0 then out := array_append(out, 'Cadastre a meta e a pontuação.'); end if;
  return out;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Fluxo: enviar, aprovar, devolver, nova versão
-- ---------------------------------------------------------------------
create function public.enviar_ficha(p_versao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.ficha_versoes; p text[];
begin
  if not public.pode_editar_modelagem() then
    raise exception 'Apenas quem tem edição na Modelagem envia fichas para aprovação.';
  end if;
  select * into v from public.ficha_versoes where id = p_versao for update;
  if not found then raise exception 'Versão não encontrada.'; end if;
  if v.status <> 'rascunho' then raise exception 'Só rascunhos podem ser enviados (situação: %).', v.status; end if;
  p := public.problemas_ficha(p_versao);
  if cardinality(p) > 0 then
    raise exception 'A ficha ainda tem pendências: %', array_to_string(p, ' | ');
  end if;
  update public.ficha_versoes
     set status = 'em_aprovacao', rodada = rodada + 1, enviado_por = auth.uid(), enviado_em = now()
   where id = p_versao;
end;
$$;

create function public.retirar_ficha(p_versao uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.pode_editar_modelagem() then
    raise exception 'Apenas quem tem edição na Modelagem retira fichas da aprovação.';
  end if;
  update public.ficha_versoes set status = 'rascunho'
   where id = p_versao and status = 'em_aprovacao';
  if not found then raise exception 'Esta versão não está em aprovação.'; end if;
end;
$$;

create function public.decidir_ficha(
  p_versao uuid, p_funcao public.funcao_aprovacao, p_decisao public.decisao_aprovacao, p_comentario text default null)
returns public.status_ficha language plpgsql security definer set search_path = public as $$
declare v public.ficha_versoes; n int;
begin
  if not public.tem_funcao(p_funcao) then
    raise exception 'Você não responde por esta função de aprovação.';
  end if;
  select * into v from public.ficha_versoes where id = p_versao for update;
  if not found then raise exception 'Versão não encontrada.'; end if;
  if v.status <> 'em_aprovacao' then raise exception 'Esta versão não está em aprovação (situação: %).', v.status; end if;
  if exists (select 1 from public.ficha_aprovacoes where versao_id = p_versao and rodada = v.rodada and funcao = p_funcao) then
    raise exception 'Esta função já decidiu nesta rodada.';
  end if;
  if exists (select 1 from public.ficha_aprovacoes where versao_id = p_versao and rodada = v.rodada and usuario_id = auth.uid()) then
    raise exception 'A mesma pessoa não pode decidir pelas duas funções. A outra aprovação precisa ser de outra pessoa.';
  end if;
  if p_decisao = 'devolvida' and btrim(coalesce(p_comentario, '')) = '' then
    raise exception 'Para devolver, explique o que precisa ser ajustado.';
  end if;

  insert into public.ficha_aprovacoes (versao_id, rodada, funcao, usuario_id, decisao, comentario)
  values (p_versao, v.rodada, p_funcao, auth.uid(), p_decisao, nullif(btrim(coalesce(p_comentario, '')), ''));

  if p_decisao = 'devolvida' then
    update public.ficha_versoes set status = 'rascunho' where id = p_versao;
    return 'rascunho';
  end if;

  select count(distinct funcao) into n from public.ficha_aprovacoes
   where versao_id = p_versao and rodada = v.rodada and decisao = 'aprovada';
  if n = 2 then
    update public.ficha_versoes set status = 'substituida'
     where indicador_id = v.indicador_id and status = 'aprovada' and id <> p_versao;
    update public.ficha_versoes set status = 'aprovada', aprovado_em = now() where id = p_versao;
    return 'aprovada';
  end if;
  return 'em_aprovacao';
end;
$$;

-- Cria a próxima versão copiando a mais recente (conteúdo e metas).
create function public.nova_versao_ficha(p_indicador uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare base public.ficha_versoes; novo uuid;
begin
  if not public.pode_editar_modelagem() then
    raise exception 'Apenas quem tem edição na Modelagem cria versões.';
  end if;
  if exists (select 1 from public.ficha_versoes where indicador_id = p_indicador and status in ('rascunho', 'em_aprovacao')) then
    raise exception 'Já existe uma versão em aberto (rascunho ou em aprovação) para este indicador.';
  end if;
  select * into base from public.ficha_versoes where indicador_id = p_indicador order by versao desc limit 1;
  if not found then raise exception 'Indicador sem versão anterior. Crie a primeira ficha pela tela.'; end if;

  insert into public.ficha_versoes (
    indicador_id, nome, objetivo, conceituacao, importancia, metodo_calculo, numerador, denominador,
    unidade_medida, casas_decimais, polaridade, periodicidade, fonte_dados, fonte_verificacao,
    observacoes, referencia_meta, referencias, tipos_servico, origem, nota_interna)
  values (
    base.indicador_id, base.nome, base.objetivo, base.conceituacao, base.importancia, base.metodo_calculo,
    base.numerador, base.denominador, base.unidade_medida, base.casas_decimais, base.polaridade,
    base.periodicidade, base.fonte_dados, base.fonte_verificacao, base.observacoes, base.referencia_meta,
    base.referencias, base.tipos_servico, 'Copiada da versão ' || base.versao, base.nota_interna)
  returning id into novo;

  insert into public.ficha_componentes (versao_id, ordem, rotulo, tipo_regra, operador, valor, faixas, pontos_max, meta_texto)
  select novo, ordem, rotulo, tipo_regra, operador, valor, faixas, pontos_max, meta_texto
  from public.ficha_componentes where versao_id = base.id;

  return novo;
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Auditoria das novas tabelas
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['funcoes_aprovacao', 'grupos_indicador', 'indicadores', 'ficha_versoes',
                           'ficha_componentes', 'ficha_aprovacoes'] loop
    execute format(
      'create trigger trg_auditoria after insert or update or delete on public.%I
         for each row execute function public.registrar_auditoria()', t);
  end loop;
end;
$$;

-- A auditoria identifica a linha pelo "id"; funcoes_aprovacao não tem, então usa usuário:função.
create or replace function public.registrar_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_antes jsonb; v_depois jsonb; v_id text; r jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_antes := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_depois := to_jsonb(new); end if;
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
-- 10. Segurança (RLS)
-- ---------------------------------------------------------------------
alter table public.funcoes_aprovacao enable row level security;
alter table public.grupos_indicador  enable row level security;
alter table public.indicadores       enable row level security;
alter table public.ficha_versoes     enable row level security;
alter table public.ficha_componentes enable row level security;
alter table public.ficha_aprovacoes  enable row level security;

revoke all on public.funcoes_aprovacao, public.grupos_indicador, public.indicadores,
              public.ficha_versoes, public.ficha_componentes, public.ficha_aprovacoes from anon;
revoke all on sequence public.indicador_codigo_seq from anon;

-- Funções de aprovação: todos com acesso veem quem aprova; só o admin altera.
create policy funcoes_ler on public.funcoes_aprovacao for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy funcoes_incluir on public.funcoes_aprovacao for insert to authenticated
  with check ((select public.eh_admin()));
create policy funcoes_excluir on public.funcoes_aprovacao for delete to authenticated
  using ((select public.eh_admin()));
revoke update on public.funcoes_aprovacao from authenticated;

-- Grupos e indicadores: leitura para quem tem alguma área; edição pela Modelagem; exclusão só admin.
create policy grupos_ler on public.grupos_indicador for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy grupos_incluir on public.grupos_indicador for insert to authenticated
  with check ((select public.pode_editar_modelagem()));
create policy grupos_alterar on public.grupos_indicador for update to authenticated
  using ((select public.pode_editar_modelagem())) with check ((select public.pode_editar_modelagem()));
create policy grupos_excluir on public.grupos_indicador for delete to authenticated
  using ((select public.eh_admin()));

create policy indicadores_ler on public.indicadores for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy indicadores_incluir on public.indicadores for insert to authenticated
  with check ((select public.pode_editar_modelagem()));
create policy indicadores_alterar on public.indicadores for update to authenticated
  using ((select public.pode_editar_modelagem())) with check ((select public.pode_editar_modelagem()));
create policy indicadores_excluir on public.indicadores for delete to authenticated
  using ((select public.eh_admin()));
-- O código é gerado pelo sistema e não muda.
revoke update on public.indicadores from authenticated;
grant update (nome_curto, grupo_id, categoria, ordem, ativo) on public.indicadores to authenticated;

-- Versões: leitura geral; a Modelagem inclui, edita e exclui rascunhos.
create policy versoes_ler on public.ficha_versoes for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy versoes_incluir on public.ficha_versoes for insert to authenticated
  with check ((select public.pode_editar_modelagem()));
create policy versoes_alterar on public.ficha_versoes for update to authenticated
  using ((select public.pode_editar_modelagem()) and status = 'rascunho')
  with check ((select public.pode_editar_modelagem()) and status = 'rascunho');
create policy versoes_excluir on public.ficha_versoes for delete to authenticated
  using ((select public.pode_editar_modelagem()) and status = 'rascunho');
-- Situação, rodada e datas de envio/aprovação mudam só pelas funções do fluxo.
revoke update on public.ficha_versoes from authenticated;
grant update (nome, objetivo, conceituacao, importancia, metodo_calculo, numerador, denominador,
              unidade_medida, casas_decimais, polaridade, periodicidade, fonte_dados, fonte_verificacao,
              observacoes, referencia_meta, referencias, tipos_servico, origem, motivo_alteracao, nota_interna)
  on public.ficha_versoes to authenticated;

create policy componentes_ler on public.ficha_componentes for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy componentes_incluir on public.ficha_componentes for insert to authenticated
  with check ((select public.pode_editar_modelagem()));
create policy componentes_alterar on public.ficha_componentes for update to authenticated
  using ((select public.pode_editar_modelagem())) with check ((select public.pode_editar_modelagem()));
create policy componentes_excluir on public.ficha_componentes for delete to authenticated
  using ((select public.pode_editar_modelagem()));

-- Decisões: leitura geral; escrita só pela função decidir_ficha.
create policy aprovacoes_ler on public.ficha_aprovacoes for select to authenticated
  using ((select public.tem_algum_acesso()));
revoke insert, update, delete, truncate on public.ficha_aprovacoes from authenticated;

-- Funções internas fora do alcance de visitantes.
revoke execute on function public.indicador_ao_incluir() from public, anon, authenticated;
revoke execute on function public.ficha_ao_incluir() from public, anon, authenticated;
revoke execute on function public.ficha_ao_alterar() from public, anon, authenticated;
revoke execute on function public.ficha_ao_excluir() from public, anon, authenticated;
revoke execute on function public.componente_ao_mudar() from public, anon, authenticated;
revoke execute on function public.enviar_ficha(uuid) from anon;
revoke execute on function public.retirar_ficha(uuid) from anon;
revoke execute on function public.decidir_ficha(uuid, public.funcao_aprovacao, public.decisao_aprovacao, text) from anon;
revoke execute on function public.nova_versao_ficha(uuid) from anon;
revoke execute on function public.problemas_ficha(uuid) from anon;
revoke execute on function public.nomes_usuarios(uuid[]) from anon;
revoke execute on function public.aprovadores() from anon;

-- ---------------------------------------------------------------------
-- 11. Grupos iniciais (podem ser editados pela tela)
-- ---------------------------------------------------------------------
insert into public.grupos_indicador (nome, ordem) values
  ('Qualidade da assistência à saúde', 1),
  ('Eficiência da gestão hospitalar', 2),
  ('Vigilância do óbito', 3),
  ('Programa de imunização', 4),
  ('Atenção ao usuário', 5),
  ('Transparência', 6),
  ('Educação permanente', 7),
  ('Produção assistencial', 8);

commit;
