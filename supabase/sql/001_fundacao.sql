-- =====================================================================
-- Sistema de Metas dos Contratos de Gestão · DGMCG/SES-PE
-- Fase 1 · Fundação
--   usuários e matriz de acesso, cadastros base (OSS, tipos de serviço,
--   unidades, contratos), calendário de prazos, auditoria e segurança (RLS)
--
-- Como usar: Supabase > SQL Editor > New query > colar este arquivo > Run.
-- Rode primeiro no projeto de TESTE. O arquivo roda inteiro ou não roda nada.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1. Tipos
-- ---------------------------------------------------------------------
create type public.area_sistema as enum
  ('modelagem', 'acervo', 'fiscalizacao', 'monitoramento', 'descontos', 'admin');
create type public.nivel_acesso as enum ('consulta', 'edicao');
create type public.abrangencia_data as enum ('nacional', 'estadual', 'municipal', 'ponto_facultativo');
create type public.status_data as enum ('pendente', 'confirmado', 'descartado');
create type public.modelo_contrato as enum ('regular', 'emergencial');
create type public.regime_qualidade as enum ('igq', 'por_indicador');

-- ---------------------------------------------------------------------
-- 2. Usuários e matriz de acesso
-- ---------------------------------------------------------------------
create table public.usuarios (
  id                uuid primary key references auth.users (id) on delete cascade,
  nome              text not null default '',
  email             text not null,
  matricula         text,
  ativo             boolean not null default true,
  deve_trocar_senha boolean not null default true,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now()
);
comment on table public.usuarios is 'Pessoas com login no sistema. Criadas automaticamente quando o admin cria o login.';

create table public.acessos (
  usuario_id uuid not null references public.usuarios (id) on delete cascade,
  area       public.area_sistema not null,
  nivel      public.nivel_acesso not null,
  primary key (usuario_id, area)
);
comment on table public.acessos is 'Matriz de acesso: para cada área, consulta ou edição. Sem linha = sem acesso.';

-- Funções de permissão. "security definer" evita que as políticas se chamem em círculo.
create function public.tem_acesso(p_area public.area_sistema, p_nivel public.nivel_acesso default 'consulta')
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.acessos a
    join public.usuarios u on u.id = a.usuario_id
    where a.usuario_id = auth.uid()
      and u.ativo
      and a.area = p_area
      and (p_nivel = 'consulta' or a.nivel = 'edicao')
  );
$$;

create function public.eh_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tem_acesso('admin', 'edicao');
$$;

create function public.tem_algum_acesso()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.acessos a join public.usuarios u on u.id = a.usuario_id
    where a.usuario_id = auth.uid() and u.ativo
  );
$$;

create function public.pode_editar_cadastros()
returns boolean language sql stable security definer set search_path = public as $$
  select public.eh_admin()
      or public.tem_acesso('acervo', 'edicao')
      or public.tem_acesso('modelagem', 'edicao');
$$;

-- Cria a linha em "usuarios" sempre que um login é criado no Supabase Auth.
create function public.ao_criar_login()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.usuarios (id, nome, email, matricula)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nome', ''),
    coalesce(new.email, ''),
    nullif(new.raw_user_meta_data ->> 'matricula', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger trg_ao_criar_login
  after insert on auth.users
  for each row execute function public.ao_criar_login();

-- O próprio usuário informa que já trocou a senha temporária.
create function public.marcar_senha_trocada()
returns void language sql security definer set search_path = public as $$
  update public.usuarios set deve_trocar_senha = false where id = auth.uid();
$$;

-- Dados do usuário logado e suas áreas, numa chamada só (usado pela tela).
create function public.meu_perfil()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', u.id, 'nome', u.nome, 'email', u.email, 'matricula', u.matricula,
    'ativo', u.ativo, 'deve_trocar_senha', u.deve_trocar_senha,
    'acessos', coalesce(
      (select jsonb_object_agg(a.area, a.nivel) from public.acessos a where a.usuario_id = u.id),
      '{}'::jsonb)
  )
  from public.usuarios u
  where u.id = auth.uid();
$$;

-- atualizado_em automático
create function public.tocar_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

create trigger trg_usuarios_atualizado before update on public.usuarios
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- 3. Cadastros base
-- ---------------------------------------------------------------------
create table public.oss (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  cnpj          text,
  ativo         boolean not null default true,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (nome)
);
comment on table public.oss is 'Organizações Sociais de Saúde.';

create table public.tipos_servico (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null unique,
  descricao     text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.tipos_servico is 'Hospital, UPA, UPAE, carreta... Define os grupos de comparação do ranking.';

create table public.unidades (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null,
  sigla           text,
  tipo_servico_id uuid references public.tipos_servico (id),
  municipio       text,
  cnes            text,
  ativo           boolean not null default true,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  unique (nome)
);

create table public.contratos (
  id                uuid primary key default gen_random_uuid(),
  numero            text not null unique,          -- ex.: 023/2022
  unidade_id        uuid not null references public.unidades (id),
  oss_id            uuid not null references public.oss (id),
  modelo            public.modelo_contrato not null default 'regular',
  regime_qualidade  public.regime_qualidade not null default 'por_indicador',
  data_assinatura   date,
  vigencia_inicio   date,
  vigencia_fim      date,
  processo_sei      text,
  observacoes       text,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),
  check (vigencia_fim is null or vigencia_inicio is null or vigencia_fim >= vigencia_inicio)
);
comment on column public.contratos.regime_qualidade is 'igq = pontuação 0 a 100; por_indicador = modelo anterior, desconto por indicador.';

create trigger trg_oss_atualizado before update on public.oss
  for each row execute function public.tocar_atualizado_em();
create trigger trg_tipos_atualizado before update on public.tipos_servico
  for each row execute function public.tocar_atualizado_em();
create trigger trg_unidades_atualizado before update on public.unidades
  for each row execute function public.tocar_atualizado_em();
create trigger trg_contratos_atualizado before update on public.contratos
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------
-- 4. Calendário de prazos
-- ---------------------------------------------------------------------
create table public.calendario (
  id             uuid primary key default gen_random_uuid(),
  data           date not null,
  descricao      text not null,
  abrangencia    public.abrangencia_data not null,
  status         public.status_data not null default 'pendente',
  fonte          text,
  url_fonte      text,
  trecho         text,
  confirmado_por uuid references public.usuarios (id),
  confirmado_em  timestamptz,
  criado_em      timestamptz not null default now(),
  unique (data, descricao)
);
comment on table public.calendario is 'Feriados e pontos facultativos. Só datas confirmadas mudam prazos.';

-- Dia útil na SES-PE: segunda a sexta e sem data confirmada no calendário.
create function public.eh_dia_util(p_data date)
returns boolean language sql stable security definer set search_path = public as $$
  select extract(isodow from p_data) < 6
     and not exists (select 1 from public.calendario c where c.data = p_data and c.status = 'confirmado');
$$;

create function public.proximo_dia_util(p_data date)
returns date language plpgsql stable security definer set search_path = public as $$
declare d date := p_data;
begin
  while not public.eh_dia_util(d) loop
    d := d + 1;
  end loop;
  return d;
end;
$$;

-- Prazo do relatório: dia 20 do mês seguinte à competência ou o próximo dia útil.
create function public.prazo_relatorio(p_competencia date)
returns date language sql stable security definer set search_path = public as $$
  select public.proximo_dia_util(
    (date_trunc('month', p_competencia) + interval '1 month')::date + 19
  );
$$;

-- Domingo de Páscoa (algoritmo gregoriano anônimo), base das datas móveis.
create function public.pascoa(p_ano int)
returns date language plpgsql immutable as $$
declare a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int; mes int; dia int;
begin
  a := p_ano % 19; b := p_ano / 100; c := p_ano % 100; d := b / 4; e := b % 4;
  f := (b + 8) / 25; g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30;
  i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - h - k) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  mes := (h + l - 7 * m + 114) / 31; dia := ((h + l - 7 * m + 114) % 31) + 1;
  return make_date(p_ano, mes, dia);
end;
$$;

-- Gera o calendário-base de um ano.
--   Nacionais (lei federal): já entram confirmados.
--   Estaduais, municipais e pontos facultativos usuais: entram PENDENTES,
--   para o administrador confirmar com base no Diário Oficial do ano.
create function public.gerar_calendario_base(p_ano int)
returns int language plpgsql security definer set search_path = public as $$
declare p date := public.pascoa(p_ano); n int;
begin
  -- Pelo SQL Editor (sem login) ou por administrador logado.
  if auth.uid() is not null and not public.eh_admin() then
    raise exception 'Apenas administradores podem gerar o calendário.';
  end if;
  insert into public.calendario (data, descricao, abrangencia, status, fonte) values
    (make_date(p_ano, 1, 1),   'Confraternização Universal',      'nacional', 'confirmado', 'Lei federal'),
    (p - 2,                    'Sexta-feira Santa',               'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 4, 21),  'Tiradentes',                      'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 5, 1),   'Dia do Trabalho',                 'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 9, 7),   'Independência do Brasil',         'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 10, 12), 'Nossa Senhora Aparecida',         'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 11, 2),  'Finados',                         'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 11, 15), 'Proclamação da República',        'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 11, 20), 'Dia Nacional de Zumbi e da Consciência Negra', 'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 12, 25), 'Natal',                           'nacional', 'confirmado', 'Lei federal'),
    (make_date(p_ano, 3, 6),   'Data Magna de Pernambuco',        'estadual', 'pendente', 'Tabela padrão: confirmar'),
    (make_date(p_ano, 6, 24),  'São João',                        'estadual', 'pendente', 'Tabela padrão: confirmar'),
    (make_date(p_ano, 3, 12),  'Aniversário do Recife',           'municipal', 'pendente', 'Tabela padrão: confirmar'),
    (make_date(p_ano, 7, 16),  'Nossa Senhora do Carmo',          'municipal', 'pendente', 'Tabela padrão: confirmar'),
    (make_date(p_ano, 12, 8),  'Nossa Senhora da Conceição',      'municipal', 'pendente', 'Tabela padrão: confirmar'),
    (p - 48,                   'Carnaval (segunda-feira)',        'ponto_facultativo', 'pendente', 'Usual: confirmar no DOE'),
    (p - 47,                   'Carnaval (terça-feira)',          'ponto_facultativo', 'pendente', 'Usual: confirmar no DOE'),
    (p - 46,                   'Quarta-feira de Cinzas',          'ponto_facultativo', 'pendente', 'Usual: confirmar no DOE (meio expediente?)'),
    (p + 60,                   'Corpus Christi',                  'ponto_facultativo', 'pendente', 'Usual: confirmar no DOE'),
    (make_date(p_ano, 10, 28), 'Dia do Servidor Público',         'ponto_facultativo', 'pendente', 'Usual: confirmar no DOE')
  on conflict (data, descricao) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

create function public.confirmar_data(p_id uuid, p_status public.status_data)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then
    raise exception 'Apenas administradores confirmam datas do calendário.';
  end if;
  update public.calendario
     set status = p_status,
         confirmado_por = auth.uid(),
         confirmado_em = now()
   where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Auditoria (quem mudou o quê e quando)
-- ---------------------------------------------------------------------
create table public.auditoria (
  id          bigint generated always as identity primary key,
  momento     timestamptz not null default now(),
  usuario_id  uuid,
  papel       text not null,
  tabela      text not null,
  operacao    text not null,
  registro_id text,
  antes       jsonb,
  depois      jsonb
);
create index auditoria_momento_idx on public.auditoria (momento desc);
create index auditoria_tabela_idx on public.auditoria (tabela, registro_id);

create function public.registrar_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_antes jsonb; v_depois jsonb; v_id text;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_antes := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_depois := to_jsonb(new); end if;
  v_id := coalesce(v_depois, v_antes) ->> 'id';
  if v_id is null and tg_table_name = 'acessos' then
    v_id := (coalesce(v_depois, v_antes) ->> 'usuario_id') || ':' || (coalesce(v_depois, v_antes) ->> 'area');
  end if;
  insert into public.auditoria (usuario_id, papel, tabela, operacao, registro_id, antes, depois)
  values (
    auth.uid(),
    coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', session_user::text),
    tg_table_name, tg_op, v_id, v_antes, v_depois);
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['usuarios', 'acessos', 'oss', 'tipos_servico', 'unidades', 'contratos', 'calendario'] loop
    execute format(
      'create trigger trg_auditoria after insert or update or delete on public.%I
         for each row execute function public.registrar_auditoria()', t);
  end loop;
end;
$$;

-- Regra do "último administrador" (depende da auditoria para saber se já houve admin).
create function public.garantir_um_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.auditoria where tabela = 'acessos' and (depois ->> 'area') = 'admin')
     and not exists (
       select 1 from public.acessos a join public.usuarios u on u.id = a.usuario_id
       where a.area = 'admin' and a.nivel = 'edicao' and u.ativo)
  then
    raise exception 'Operação bloqueada: o sistema precisa de pelo menos um administrador ativo.';
  end if;
  return null;
end;
$$;

create constraint trigger trg_um_admin_acessos
  after update or delete on public.acessos
  deferrable initially deferred
  for each row execute function public.garantir_um_admin();
create constraint trigger trg_um_admin_usuarios
  after update of ativo on public.usuarios
  deferrable initially deferred
  for each row execute function public.garantir_um_admin();

-- ---------------------------------------------------------------------
-- 6. Segurança: RLS em todas as tabelas, negando tudo por padrão
-- ---------------------------------------------------------------------
alter table public.usuarios      enable row level security;
alter table public.acessos       enable row level security;
alter table public.oss           enable row level security;
alter table public.tipos_servico enable row level security;
alter table public.unidades      enable row level security;
alter table public.contratos     enable row level security;
alter table public.calendario    enable row level security;
alter table public.auditoria     enable row level security;

-- Visitante sem login (anon) não toca em nada.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- usuarios: cada um vê a si; admin (consulta ou edição) vê todos.
create policy usuarios_ler on public.usuarios for select to authenticated
  using (id = (select auth.uid()) or (select public.tem_acesso('admin')));
create policy usuarios_editar on public.usuarios for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));
-- Pela tela, só estas colunas podem ser alteradas. E-mail e senha mudam pela função de servidor.
revoke insert, update, delete on public.usuarios from authenticated;
grant update (nome, matricula, ativo) on public.usuarios to authenticated;

-- acessos
create policy acessos_ler on public.acessos for select to authenticated
  using (usuario_id = (select auth.uid()) or (select public.tem_acesso('admin')));
create policy acessos_incluir on public.acessos for insert to authenticated
  with check ((select public.eh_admin()));
create policy acessos_alterar on public.acessos for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy acessos_excluir on public.acessos for delete to authenticated
  using ((select public.eh_admin()));

-- cadastros base: leitura para quem tem alguma área; edição para admin, acervo ou modelagem.
do $$
declare t text;
begin
  foreach t in array array['oss', 'tipos_servico', 'unidades', 'contratos'] loop
    execute format('create policy %1$s_ler on public.%1$I for select to authenticated using ((select public.tem_algum_acesso()))', t);
    execute format('create policy %1$s_incluir on public.%1$I for insert to authenticated with check ((select public.pode_editar_cadastros()))', t);
    execute format('create policy %1$s_alterar on public.%1$I for update to authenticated using ((select public.pode_editar_cadastros())) with check ((select public.pode_editar_cadastros()))', t);
    execute format('create policy %1$s_excluir on public.%1$I for delete to authenticated using ((select public.eh_admin()))', t);
  end loop;
end;
$$;

-- calendário: leitura para quem tem alguma área; edição só admin.
create policy calendario_ler on public.calendario for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy calendario_incluir on public.calendario for insert to authenticated
  with check ((select public.eh_admin()));
create policy calendario_alterar on public.calendario for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy calendario_excluir on public.calendario for delete to authenticated
  using ((select public.eh_admin()));

-- auditoria: só leitura, só para quem tem a área admin. Ninguém altera ou apaga.
create policy auditoria_ler on public.auditoria for select to authenticated
  using ((select public.tem_acesso('admin')));
revoke insert, update, delete, truncate on public.auditoria from authenticated;

-- funções internas não ficam expostas para visitantes
revoke execute on function public.garantir_um_admin() from public, anon, authenticated;
revoke execute on function public.ao_criar_login() from public, anon, authenticated;
revoke execute on function public.registrar_auditoria() from public, anon, authenticated;
revoke execute on function public.gerar_calendario_base(int) from anon;
revoke execute on function public.confirmar_data(uuid, public.status_data) from anon;
revoke execute on function public.marcar_senha_trocada() from anon;
revoke execute on function public.meu_perfil() from anon;

-- ---------------------------------------------------------------------
-- 7. Dados iniciais
-- ---------------------------------------------------------------------
insert into public.tipos_servico (nome, descricao) values
  ('Hospital', 'Hospital geral ou especializado'),
  ('Maternidade', 'Hospital ou serviço materno-infantil'),
  ('UPA', 'Unidade de Pronto Atendimento'),
  ('UPAE', 'Unidade Pernambucana de Atenção Especializada'),
  ('Centro de Reabilitação', null),
  ('Serviço itinerante', 'Ex.: Carreta da Mulher Pernambucana'),
  ('Programa', 'Ex.: Aprender com Saúde');

-- Logins que já existiam antes deste arquivo (ex.: criados em Authentication > Users)
insert into public.usuarios (id, nome, email, matricula)
select id,
       coalesce(raw_user_meta_data ->> 'nome', ''),
       coalesce(email, ''),
       nullif(raw_user_meta_data ->> 'matricula', '')
from auth.users
on conflict (id) do nothing;

select public.gerar_calendario_base(extract(year from now())::int);
select public.gerar_calendario_base(extract(year from now())::int + 1);

commit;
