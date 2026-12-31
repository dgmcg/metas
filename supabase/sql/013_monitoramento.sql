-- =====================================================================
-- Sistema de Metas · Fase 5 · Monitoramento
--
-- O painel usa só dado validado: a fotografia da última validação de cada
-- trimestre (trimestre_versoes). Lançamento em aberto ou em retificação não
-- aparece até ser validado. As permissões são as das tabelas (RLS).
--
-- Rodar depois do 011. Pode rodar mais de uma vez.
-- =====================================================================
begin;

create or replace function public.monitoramento_resultados(p_desde date, p_contrato uuid default null)
returns table (
  contrato_id     uuid,
  trimestre_id    uuid,
  versao          int,
  competencia     date,
  quadro_item_id  uuid,
  indicador_id    uuid,
  componente_id   uuid,
  ficha_versao_id uuid,
  numerador       numeric,
  denominador     numeric,
  valor           numeric,
  situacao        text,
  motivo          text,
  condicao_zera   boolean,
  pontos          numeric,
  cumprida        boolean
)
language sql stable security invoker set search_path = public as $$
  with ultima as (
    select distinct on (v.trimestre_id) v.trimestre_id, v.versao, v.resultados
      from public.trimestre_versoes v
     order by v.trimestre_id, v.versao desc
  )
  select t.contrato_id, u.trimestre_id, u.versao, r.competencia, r.quadro_item_id, qi.indicador_id, r.componente_id,
         qi.ficha_versao_id, r.numerador, r.denominador, r.valor, r.situacao, r.motivo,
         coalesce(r.condicao_zera, false), r.pontos, r.cumprida
    from ultima u
    join public.trimestres t on t.id = u.trimestre_id
    cross join lateral jsonb_to_recordset(u.resultados) as r(
      competencia date, quadro_item_id uuid, componente_id uuid, numerador numeric, denominador numeric,
      valor numeric, situacao text, motivo text, condicao_zera boolean, pontos numeric, cumprida boolean)
    join public.quadro_itens qi on qi.id = r.quadro_item_id
   where r.competencia >= p_desde
     and (p_contrato is null or t.contrato_id = p_contrato)
   order by t.contrato_id, r.competencia;
$$;
comment on function public.monitoramento_resultados(date, uuid) is
  'Resultados validados (última validação de cada trimestre) a partir de uma competência. Base do painel de monitoramento.';

revoke execute on function public.monitoramento_resultados(date, uuid) from public, anon;
grant execute on function public.monitoramento_resultados(date, uuid) to authenticated;

commit;
