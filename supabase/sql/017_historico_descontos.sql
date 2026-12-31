-- =====================================================================
-- Sistema de Metas · Fase 6b · Histórico de descontos (AppSheet)
--
-- Traz os descontos antigos da planilha do AppSheet como apontamentos,
-- com as etapas que a planilha registrou (notificação, defesa, decisão,
-- compensação, recurso, envio à GAFCG). O apontamento importado não tem
-- trimestre validado no sistema: guarda o identificador de origem e não
-- entra na geração nem no recálculo automáticos.
--
-- Rodar depois do 015. Pode rodar uma vez só.
-- =====================================================================
begin;

alter table public.apontamentos
  add column id_externo text unique,
  alter column trimestre_id drop not null,
  alter column versao_trimestre drop not null,
  alter column percentual drop not null,
  alter column meses_base set default '{}';
alter table public.apontamentos drop constraint if exists apontamentos_percentual_check;
alter table public.apontamentos
  add constraint apontamentos_origem_chk check (id_externo is not null or (trimestre_id is not null and versao_trimestre is not null and percentual > 0)),
  add constraint apontamentos_percentual_chk check (percentual is null or percentual > 0);
alter table public.apontamento_eventos add column importado boolean not null default false;

comment on column public.apontamentos.id_externo is 'Identificador de origem do histórico importado (ex.: AppSheet ID_Desconto + item). Nulo nos apontamentos gerados pelo sistema.';

-- De-para dos códigos de unidade da planilha para os contratos do sistema.
create table public.mapa_unidades_historico (
  codigo      text primary key,
  contrato_id uuid not null references public.contratos(id),
  atualizado_por uuid default auth.uid() references auth.users(id),
  atualizado_em  timestamptz not null default now()
);

-- O recálculo pelo repasse vale só para os apontamentos gerados pelo sistema.
create or replace function public.recalcular_valores(p_contrato uuid)
returns int language plpgsql security definer set search_path = public as $$
declare a record; total numeric; b numeric; m date; falta boolean; n int := 0; novo numeric;
begin
  if not public.pode_descontar() then raise exception 'Apenas quem tem edição em Descontos recalcula valores.'; end if;
  for a in select * from public.apontamentos where contrato_id = p_contrato and status = 'apontado' and id_externo is null loop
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

-- Importa um item do histórico. Devolve false se o item já tinha sido importado.
create function public.importar_desconto_historico(p jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare ap uuid; e jsonb; st public.status_desconto; valor numeric; final numeric;
begin
  if not public.pode_descontar() then raise exception 'Apenas quem tem edição em Descontos importa o histórico.'; end if;
  if coalesce(p ->> 'id_externo', '') = '' then raise exception 'Item sem identificador de origem.'; end if;
  if exists (select 1 from public.apontamentos where id_externo = p ->> 'id_externo') then return false; end if;
  if not exists (select 1 from public.contratos where id = (p ->> 'contrato_id')::uuid) then
    raise exception 'Contrato não encontrado para o item %.', p ->> 'id_externo';
  end if;
  valor := (p ->> 'valor')::numeric;
  final := (p ->> 'valor_final')::numeric;
  st := (p ->> 'status')::public.status_desconto;
  if valor is null or valor <= 0 then raise exception 'Item % sem valor apontado.', p ->> 'id_externo'; end if;
  if final is null or final < 0 or final > valor then raise exception 'Item %: valor final fora do apontado.', p ->> 'id_externo'; end if;
  if (p ->> 'trimestre')::int not between 1 and 4 then raise exception 'Item %: trimestre inválido.', p ->> 'id_externo'; end if;

  insert into public.apontamentos (contrato_id, origem, ano, trimestre, descricao, valor_calculado, valor_final, memoria, status, id_externo, numero_parecer)
  values ((p ->> 'contrato_id')::uuid, (p ->> 'origem')::public.origem_apontamento, (p ->> 'ano')::int, (p ->> 'trimestre')::int,
          p ->> 'descricao', valor, final, coalesce(p -> 'memoria', '{}'::jsonb), st, p ->> 'id_externo', nullif(p ->> 'numero_parecer', ''))
  returning id into ap;

  for e in select * from jsonb_array_elements(coalesce(p -> 'eventos', '[]'::jsonb)) loop
    insert into public.apontamento_eventos (apontamento_id, tipo, data, documento_sei, decisao, valor_resultante, observacao, status_depois, importado)
    values (ap, (e ->> 'tipo')::public.tipo_evento_desconto, nullif(e ->> 'data', '')::date, nullif(e ->> 'documento_sei', ''),
            nullif(e ->> 'decisao', '')::public.decisao_desconto, nullif(e ->> 'valor_resultante', '')::numeric,
            nullif(e ->> 'observacao', ''), (e ->> 'status_depois')::public.status_desconto, true);
  end loop;
  return true;
end;
$$;

-- Desfaz a importação (só o histórico; os apontamentos gerados pelo sistema não mudam).
-- Itens que já receberam etapa registrada no sistema depois da importação ficam.
create function public.desfazer_importacao_historico()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.pode_descontar() then raise exception 'Apenas quem tem edição em Descontos desfaz a importação.'; end if;
  delete from public.apontamentos a
   where a.id_externo is not null
     and not exists (select 1 from public.apontamento_eventos e where e.apontamento_id = a.id and not e.importado);
  get diagnostics n = row_count;
  return n;
end;
$$;

create trigger trg_auditoria after insert or update or delete on public.mapa_unidades_historico
  for each row execute function public.registrar_auditoria();

alter table public.mapa_unidades_historico enable row level security;
revoke all on public.mapa_unidades_historico from anon;
create policy mapa_ler on public.mapa_unidades_historico for select to authenticated using ((select public.tem_algum_acesso()));
create policy mapa_incluir on public.mapa_unidades_historico for insert to authenticated with check ((select public.pode_descontar()));
create policy mapa_alterar on public.mapa_unidades_historico for update to authenticated
  using ((select public.pode_descontar())) with check ((select public.pode_descontar()));
revoke update on public.mapa_unidades_historico from authenticated;
grant update (codigo, contrato_id) on public.mapa_unidades_historico to authenticated;

revoke execute on function public.importar_desconto_historico(jsonb) from public, anon;
revoke execute on function public.desfazer_importacao_historico() from public, anon;
grant execute on function public.importar_desconto_historico(jsonb), public.desfazer_importacao_historico() to authenticated;

commit;
