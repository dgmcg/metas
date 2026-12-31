-- =====================================================================
-- Sistema de Metas · Fase 6b · Teste da importação do histórico
-- Resultado esperado: uma linha com "TODOS OS 7 TESTES PASSARAM".
-- =====================================================================
begin;

do $$
declare
  u_des uuid := gen_random_uuid(); u_cons uuid := gen_random_uuid();
  c1 uuid; n int; ok int := 0; falhou boolean; b boolean; st public.status_desconto; x numeric; item jsonb;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_des, 'teste.hist@exemplo.invalid', '{"nome":"Histórico"}'), (u_cons, 'teste.hist.c@exemplo.invalid', '{"nome":"Consulta"}');
  insert into public.acessos values (u_des, 'descontos', 'edicao'), (u_cons, 'descontos', 'consulta');
  insert into public.oss (nome) values ('OSS teste 6b');
  insert into public.unidades (nome) values ('Unidade teste 6b');
  insert into public.contratos (numero, unidade_id, oss_id)
  values ('T-6B/2099', (select id from public.unidades where nome = 'Unidade teste 6b'), (select id from public.oss where nome = 'OSS teste 6b'))
  returning id into c1;

  item := jsonb_build_object(
    'id_externo', 'appsheet:abc123:9', 'contrato_id', c1, 'origem', 'indicador', 'ano', 2098, 'trimestre', 4,
    'descricao', 'Satisfação do Usuário', 'valor', 130907.98, 'valor_final', 130907.98, 'status', 'defesa_decidida',
    'memoria', jsonb_build_object('julgamento', 'Não acatado.'),
    'eventos', jsonb_build_array(
      jsonb_build_object('tipo', 'geracao', 'valor_resultante', 130907.98, 'status_depois', 'apontado', 'observacao', 'Importado do AppSheet'),
      jsonb_build_object('tipo', 'notificacao', 'data', '2099-01-10', 'documento_sei', '2300000214.000194/2024-91', 'status_depois', 'notificado'),
      jsonb_build_object('tipo', 'defesa', 'status_depois', 'em_defesa'),
      jsonb_build_object('tipo', 'decisao_defesa', 'decisao', 'indeferido', 'valor_resultante', 130907.98, 'status_depois', 'defesa_decidida')));

  -- T1: consulta não importa
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.importar_desconto_historico(item);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T1 falhou'; end if; ok := ok + 1;

  -- T2: importa com as etapas
  perform set_config('request.jwt.claims', json_build_object('sub', u_des, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  b := public.importar_desconto_historico(item);
  select count(*) into n from public.apontamento_eventos e join public.apontamentos a on a.id = e.apontamento_id where a.id_externo = 'appsheet:abc123:9';
  if not b or n <> 4 then raise exception 'T2 falhou: % / % eventos', b, n; end if; ok := ok + 1;

  -- T3: importar de novo não duplica
  if public.importar_desconto_historico(item) then raise exception 'T3 falhou: duplicou'; end if; ok := ok + 1;

  -- T4: valor final maior que o apontado é recusado
  begin
    perform public.importar_desconto_historico(item || jsonb_build_object('id_externo', 'appsheet:abc123:10', 'valor_final', 999999999));
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T4 falhou'; end if; ok := ok + 1;

  -- T5: o importado segue o fluxo normal (recurso → decisão → aplicação)
  perform public.registrar_evento_desconto((select id from public.apontamentos where id_externo = 'appsheet:abc123:9'), 'recurso', current_date, '1');
  perform public.registrar_evento_desconto((select id from public.apontamentos where id_externo = 'appsheet:abc123:9'), 'decisao_recurso', current_date, '2', 'indeferido');
  st := public.registrar_evento_desconto((select id from public.apontamentos where id_externo = 'appsheet:abc123:9'), 'aplicacao', current_date, '3', null, null, current_date);
  if st <> 'aplicado' then raise exception 'T5 falhou: %', st; end if; ok := ok + 1;

  -- T6: recálculo pelo repasse não mexe no importado
  execute 'reset role';
  insert into public.contrato_repasses (contrato_id, vigencia_inicio, valor_mensal) values (c1, '2098-01-01', 1000);
  execute 'set local role authenticated';
  perform public.importar_desconto_historico(item || jsonb_build_object('id_externo', 'appsheet:abc123:11', 'status', 'apontado', 'eventos', '[]'::jsonb));
  perform public.recalcular_valores(c1);
  select valor_final into x from public.apontamentos where id_externo = 'appsheet:abc123:11';
  if x <> 130907.98 then raise exception 'T6 falhou: %', x; end if; ok := ok + 1;

  -- T7: desfazer apaga só o que não andou no sistema
  n := public.desfazer_importacao_historico();
  execute 'reset role';
  if n <> 1 or not exists (select 1 from public.apontamentos where id_externo = 'appsheet:abc123:9') then
    raise exception 'T7 falhou: % apagados', n;
  end if; ok := ok + 1;

  raise notice 'TODOS OS % TESTES PASSARAM', ok;
end;
$$;

rollback;

select 'TODOS OS 7 TESTES PASSARAM · nada foi gravado no banco' as resultado;
