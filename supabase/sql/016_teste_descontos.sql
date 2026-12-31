-- =====================================================================
-- Sistema de Metas · Fase 6 · Teste dos descontos
--
-- Monta contrato, fichas, quadro e repasse de mentira DENTRO de uma
-- transação, valida trimestres e confere geração, valores, fluxo,
-- compensação, retificação e permissões. No final desfaz tudo.
--
-- Resultado esperado: uma linha com "TODOS OS 12 TESTES PASSARAM".
-- =====================================================================
begin;

do $$
declare
  u_des uuid := gen_random_uuid();   -- edição em descontos e fiscalização
  u_cons uuid := gen_random_uuid();  -- só consulta
  c1 uuid; ins uuid; q uuid; ia uuid; ip uuid; va uuid; vp uuid; ca uuid; qa uuid; qp uuid; t1 uuid; t2 uuid;
  a_prod uuid; a_igq uuid; n int; ok int := 0; x numeric; st public.status_desconto; falhou boolean; m date; tx text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_des, 'teste.desc@exemplo.invalid', '{"nome":"Descontos"}'),
    (u_cons, 'teste.desc.cons@exemplo.invalid', '{"nome":"Consulta"}');
  insert into public.acessos values (u_des, 'descontos', 'edicao'), (u_des, 'fiscalizacao', 'edicao'), (u_cons, 'descontos', 'consulta');
  insert into public.oss (nome) values ('OSS teste 6');
  insert into public.unidades (nome) values ('Unidade teste 6');
  insert into public.contratos (numero, unidade_id, oss_id)
  values ('T-6/2099', (select id from public.unidades where nome = 'Unidade teste 6'), (select id from public.oss where nome = 'OSS teste 6'))
  returning id into c1;
  insert into public.instrumentos (contrato_id, tipo, numero, vigencia_inicio) values (c1, 'termo_aditivo', '1º', '2099-01-01') returning id into ins;
  insert into public.indicadores (nome_curto, categoria) values ('F6 taxa', 'igq') returning id into ia;
  insert into public.indicadores (nome_curto, categoria) values ('F6 consultas', 'quantitativo') returning id into ip;
  insert into public.ficha_versoes (indicador_id, nome, unidade_medida) values (ia, 'Taxa', '%') returning id into va;
  insert into public.ficha_versoes (indicador_id, nome, unidade_medida) values (ip, 'Consultas', 'número') returning id into vp;
  insert into public.ficha_componentes (versao_id, tipo_regra, operador, valor, pontos_max, meta_texto)
  values (va, 'tudo_ou_nada', '<=', 20, 100, '≤ 20%') returning id into ca;
  update public.ficha_versoes set status = 'aprovada', aprovado_em = now() where id in (va, vp);
  insert into public.contrato_quadros (contrato_id) values (c1) returning id into q;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem) values (q, ia, va, 1) returning id into qa;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem, meta_mensal, faixas_repasse)
  values (q, ip, vp, 2, 100, '[{"de":85,"inclui_de":true,"ate":null,"pontos":20},{"de":70,"inclui_de":true,"ate":85,"inclui_ate":false,"pontos":15},{"de":null,"ate":70,"inclui_ate":false,"pontos":0}]')
  returning id into qp;
  update public.contrato_quadros set status = 'contratual', instrumento_id = ins, vigencia_inicio = '2099-01-01' where id = q;

  perform set_config('request.jwt.claims', json_build_object('sub', u_des, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- repasse de R$ 1.000.000/mês, excluindo R$ 100.000 de rateio da administração central → base R$ 900.000
  insert into public.contrato_repasses (contrato_id, vigencia_inicio, valor_mensal, rateio_indireto, excluir_rateio)
  values (c1, '2099-01-01', 1000000, 100000, true);
  -- 1º trimestre: produção 70% (faixa 15 de 20); IGQ de janeiro 0 ponto
  t1 := public.abrir_trimestre(c1, 2099, 1);
  for m in select generate_series('2099-01-01'::date, '2099-03-01', interval '1 month')::date loop
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, numerador, denominador)
      values (t1, m, qa, ca, case when m = '2099-01-01' then 30 else 10 end, 100);
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, valor) values (t1, m, qp, 70);
  end loop;
  perform public.validar_trimestre(t1, '010/2099');

  -- T1: repasse sobreposto é recusado
  begin
    insert into public.contrato_repasses (contrato_id, vigencia_inicio, valor_mensal) values (c1, '2099-06-01', 5);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T1 falhou: repasse sobreposto aceito'; end if; ok := ok + 1;

  -- T2: consulta não gera apontamentos
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.gerar_apontamentos(t1);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T2 falhou: consulta gerou apontamentos'; end if; ok := ok + 1;

  -- T3: gera produção (5 p.p. × 3 × 900.000 = 135.000) e IGQ de janeiro (10% × 900.000 = 90.000)
  perform set_config('request.jwt.claims', json_build_object('sub', u_des, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  n := public.gerar_apontamentos(t1);
  select id, valor_final into a_prod, x from public.apontamentos where trimestre_id = t1 and origem = 'producao';
  if n <> 2 or x <> 135000 then raise exception 'T3 falhou: % apontamentos, produção R$ %', n, x; end if;
  select id, valor_final into a_igq, x from public.apontamentos where trimestre_id = t1 and origem = 'igq';
  if x <> 90000 then raise exception 'T3 falhou: IGQ R$ %', x; end if;
  if (select compensar_ate from public.apontamentos where id = a_prod) <> 3 then raise exception 'T3 falhou: prazo de compensação'; end if;
  ok := ok + 1;

  -- T4: gerar de novo não duplica
  if public.gerar_apontamentos(t1) <> 0 or (select count(*) from public.apontamentos where trimestre_id = t1) <> 2 then
    raise exception 'T4 falhou: duplicou';
  end if; ok := ok + 1;

  -- T5: ninguém altera apontamento direto; etapas fora de ordem são recusadas
  begin
    update public.apontamentos set valor_final = 1 where id = a_igq;
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  if falhou then raise exception 'T5 falhou: alteração direta'; end if;
  begin
    perform public.registrar_evento_desconto(a_igq, 'aplicacao', current_date, '123', null, null, '2099-05-01', 'x');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T5 falhou: aplicou sem notificar'; end if;
  begin
    perform public.registrar_evento_desconto(a_igq, 'notificacao', current_date, ' ');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T5 falhou: notificou sem SEI'; end if; ok := ok + 1;

  -- T6: fluxo completo: notificação → defesa → parcial (60.000) → recurso → indeferido → aplicação
  perform public.registrar_evento_desconto(a_igq, 'notificacao', current_date, '90000001');
  perform public.registrar_evento_desconto(a_igq, 'defesa', current_date, '90000002');
  perform public.registrar_evento_desconto(a_igq, 'decisao_defesa', current_date, '90000003', 'parcialmente_deferido', 60000);
  perform public.registrar_evento_desconto(a_igq, 'recurso', current_date, '90000004');
  perform public.registrar_evento_desconto(a_igq, 'decisao_recurso', current_date, '90000005', 'indeferido');
  st := public.registrar_evento_desconto(a_igq, 'aplicacao', current_date, '90000006', null, null, '2099-05-15');
  select valor_final into x from public.apontamentos where id = a_igq;
  select count(*) into n from public.apontamento_eventos where apontamento_id = a_igq;
  if st <> 'aplicado' or x <> 60000 or n <> 7 then raise exception 'T6 falhou: % R$ % eventos %', st, x, n; end if; ok := ok + 1;

  -- T7: encerrado não recebe mais etapas
  begin
    perform public.registrar_evento_desconto(a_igq, 'cancelamento', current_date, null, null, null, null, 'tentativa de cancelar');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T7 falhou: mexeu em aplicado'; end if; ok := ok + 1;

  -- T8: compensação: 2º trimestre com 150% (excedente 105) cobre os 45 que faltaram para 85% no 1º
  t2 := public.abrir_trimestre(c1, 2099, 2);
  for m in select generate_series('2099-04-01'::date, '2099-06-01', interval '1 month')::date loop
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, numerador, denominador) values (t2, m, qa, ca, 10, 100);
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, valor) values (t2, m, qp, 150);
  end loop;
  perform public.validar_trimestre(t2, '020/2099');
  perform public.gerar_apontamentos(t2);
  select status, valor_final into st, x from public.apontamentos where id = a_prod;
  if st <> 'compensado' or x <> 0 then raise exception 'T8 falhou: % R$ %', st, x; end if;
  if not exists (select 1 from public.apontamento_eventos where apontamento_id = a_prod and tipo = 'compensacao') then
    raise exception 'T8 falhou: sem evento de compensação';
  end if; ok := ok + 1;

  -- T9: retificação do 1º trimestre: o que estava só apontado é substituído; o aplicado recebe aviso
  perform public.abrir_retificacao(t1, 'Correção da produção de março');
  update public.resultados set valor = 50 where trimestre_id = t1 and quadro_item_id = qp and competencia = '2099-03-01';
  perform public.validar_trimestre(t1, '010/2099');
  n := public.gerar_apontamentos(t1);
  if n < 2 then raise exception 'T9 falhou: % apontamentos novos', n; end if;
  if not exists (select 1 from public.apontamento_eventos where apontamento_id = a_igq and tipo = 'retificacao') then
    raise exception 'T9 falhou: aplicado sem aviso de retificação';
  end if;
  if (select status from public.apontamentos where id = a_igq) <> 'aplicado' then raise exception 'T9 falhou: aplicado mudou'; end if;
  ok := ok + 1;

  -- T10: sem repasse cadastrado, o valor fica pendente; cadastrado, recalcula
  execute 'reset role';
  delete from public.contrato_repasses where contrato_id = c1;
  insert into public.contrato_repasses (contrato_id, vigencia_inicio, vigencia_fim, valor_mensal) values (c1, '2099-01-01', '2099-03-31', 1000000);
  execute 'set local role authenticated';
  perform public.abrir_retificacao(t2, 'teste de base');
  update public.resultados set numerador = 30 where trimestre_id = t2 and quadro_item_id = qa and competencia = '2099-04-01';
  perform public.validar_trimestre(t2, '020/2099');
  perform public.gerar_apontamentos(t2);
  select valor_final into x from public.apontamentos where trimestre_id = t2 and origem = 'igq' and versao_trimestre = 2;
  if x is not null then raise exception 'T10 falhou: valor sem base %', x; end if;
  begin
    perform public.registrar_evento_desconto((select id from public.apontamentos where trimestre_id = t2 and origem = 'igq' and versao_trimestre = 2), 'notificacao', current_date, '1');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T10 falhou: notificou sem valor'; end if;
  insert into public.contrato_repasses (contrato_id, vigencia_inicio, valor_mensal) values (c1, '2099-04-01', 2000000);
  n := public.recalcular_valores(c1);
  select valor_final into x from public.apontamentos where trimestre_id = t2 and origem = 'igq' and versao_trimestre = 2;
  if x <> 200000 then raise exception 'T10 falhou: recalculado R$ % (% atualizados)', x, n; end if; ok := ok + 1;

  -- T11: consulta lê, mas não grava repasse
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.apontamentos where contrato_id = c1;
  begin
    insert into public.contrato_repasses (contrato_id, vigencia_inicio, vigencia_fim, valor_mensal) values (c1, '2098-01-01', '2098-12-31', 1);
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  execute 'reset role';
  if n < 4 or falhou then raise exception 'T11 falhou: leu % / gravou %', n, falhou; end if; ok := ok + 1;

  -- T12: auditoria registra as etapas
  select count(*) into n from public.auditoria where tabela = 'apontamento_eventos' and usuario_id = u_des;
  if n < 7 then raise exception 'T12 falhou: % registros', n; end if; ok := ok + 1;

  raise notice 'TODOS OS % TESTES PASSARAM', ok;
end;
$$;

rollback;

select 'TODOS OS 12 TESTES PASSARAM · nada foi gravado no banco' as resultado;
