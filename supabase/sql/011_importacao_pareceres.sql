-- =====================================================================
-- Sistema de Metas · Fase 4b · Importação de pareceres CTAI em PDF
--
-- Guarda o parecer antigo que serviu de fonte para os lançamentos de um
-- trimestre: nome e "impressão digital" (SHA-256) do arquivo, número do
-- parecer, texto (com busca) e o que foi lido das tabelas, para conferência.
-- Os resultados em si entram na tabela resultados, pelo fluxo normal.
--
-- Rodar depois do 009. Pode rodar uma vez só.
-- =====================================================================
begin;

create table public.pareceres_importados (
  id             uuid primary key default gen_random_uuid(),
  trimestre_id   uuid not null references public.trimestres(id) on delete cascade,
  arquivo_nome   text not null check (btrim(arquivo_nome) <> ''),
  arquivo_hash   text not null check (arquivo_hash ~ '^[0-9a-f]{64}$'),
  paginas        int  not null check (paginas > 0),
  numero_parecer text,
  link_sei       text check (link_sei is null or link_sei ~ '^https://'),
  texto          text not null default '',
  texto_busca    tsvector generated always as (to_tsvector('portuguese', coalesce(texto, ''))) stored,
  extraido       jsonb not null default '[]'::jsonb,
  importado_por  uuid default auth.uid() references auth.users(id),
  importado_em   timestamptz not null default now()
);
comment on table public.pareceres_importados is
  'Parecer CTAI em PDF usado como fonte dos lançamentos de um trimestre (importação de histórico).';
create unique index pareceres_importados_hash on public.pareceres_importados (trimestre_id, arquivo_hash);
create index pareceres_importados_busca on public.pareceres_importados using gin (texto_busca);

-- Trimestre validado não recebe nem perde parecer importado.
create function public.parecer_importado_ao_gravar()
returns trigger language plpgsql set search_path = public as $$
declare st public.status_trimestre;
begin
  select status into st from public.trimestres where id = coalesce(new.trimestre_id, old.trimestre_id);
  if st = 'validado' then
    raise exception 'Este trimestre já está validado. Para mudar, abra uma retificação.';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger trg_parecer_importado before insert or delete on public.pareceres_importados
  for each row execute function public.parecer_importado_ao_gravar();

-- A auditoria guarda só o tamanho do texto e da extração, não o conteúdo inteiro.
create or replace function public.registrar_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_antes jsonb; v_depois jsonb; v_id text; r jsonb;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_antes := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_depois := to_jsonb(new); end if;
  if tg_table_name in ('instrumentos', 'pareceres_importados') then
    v_antes := v_antes - 'texto_busca'
      || case when v_antes ? 'texto' then jsonb_build_object('texto', '[' || length(v_antes ->> 'texto') || ' caracteres]') else '{}'::jsonb end
      || case when v_antes ? 'extraido' then jsonb_build_object('extraido', '[' || jsonb_array_length(v_antes -> 'extraido') || ' blocos]') else '{}'::jsonb end;
    v_depois := v_depois - 'texto_busca'
      || case when v_depois ? 'texto' then jsonb_build_object('texto', '[' || length(v_depois ->> 'texto') || ' caracteres]') else '{}'::jsonb end
      || case when v_depois ? 'extraido' then jsonb_build_object('extraido', '[' || jsonb_array_length(v_depois -> 'extraido') || ' blocos]') else '{}'::jsonb end;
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

create trigger trg_auditoria after insert or update or delete on public.pareceres_importados
  for each row execute function public.registrar_auditoria();

-- Busca nos pareceres importados (mesmo formato da busca do acervo).
create function public.buscar_pareceres(p_termo text)
returns table (id uuid, trimestre_id uuid, contrato_id uuid, ano int, trimestre int, numero_parecer text,
               arquivo_nome text, trecho text, relevancia real)
language sql stable security invoker set search_path = public as $$
  select p.id, p.trimestre_id, t.contrato_id, t.ano, t.trimestre, p.numero_parecer, p.arquivo_nome,
         ts_headline('portuguese', p.texto, websearch_to_tsquery('portuguese', p_termo),
                     'StartSel=«, StopSel=», MaxFragments=2, MinWords=8, MaxWords=24, FragmentDelimiter=" … "'),
         ts_rank(p.texto_busca, websearch_to_tsquery('portuguese', p_termo))
    from public.pareceres_importados p
    join public.trimestres t on t.id = p.trimestre_id
   where p.texto_busca @@ websearch_to_tsquery('portuguese', p_termo)
   order by 9 desc
   limit 50;
$$;

alter table public.pareceres_importados enable row level security;
revoke all on public.pareceres_importados from anon;
create policy pareceres_imp_ler on public.pareceres_importados for select to authenticated
  using ((select public.tem_algum_acesso()));
create policy pareceres_imp_incluir on public.pareceres_importados for insert to authenticated
  with check ((select public.pode_fiscalizar()));
create policy pareceres_imp_excluir on public.pareceres_importados for delete to authenticated
  using ((select public.pode_fiscalizar()));
revoke insert, update on public.pareceres_importados from authenticated;
grant insert (trimestre_id, arquivo_nome, arquivo_hash, paginas, numero_parecer, link_sei, texto, extraido)
  on public.pareceres_importados to authenticated;

revoke execute on function public.parecer_importado_ao_gravar() from public, anon, authenticated;
revoke execute on function public.buscar_pareceres(text) from anon;

commit;
