-- =====================================================================
-- Sistema de Metas · Fase 5 · Teste do monitoramento
--
-- Monta contrato, fichas e quadro de mentira DENTRO de uma transação e
-- confere que o painel só enxerga dado validado. No final desfaz tudo.
--
-- Resultado esperado: uma linha com "TODOS OS 6 TESTES PASSARAM".
-- =====================================================================
begin;

do $$
declare
  u_fis uuid := gen_random_uuid();
  u_mon uuid := gen_random_uuid();
  u_sem uuid := gen_random_uuid();
  c1 uuid; ins uuid; q uuid; ia uuid; ip uuid; va uuid; vp uuid; ca uuid; qa uuid; qp uuid; t1 uuid;
  n int; x numeric; ok int := 0; falhou boolean; m date;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_fis, 'teste.mon.fis@exemplo.invalid', '{"nome":"Fiscal"}'),
    (u_mon, 'teste.mon@exemplo.invalid', '{"nome":"Monitoramento"}'),
    (u_sem, 'teste.mon.sem@exemplo.invalid', '{"nome":"Sem acesso"}');
  insert into public.acessos values (u_fis, 'fiscalizacao', 'edicao'), (u_mon, 'monitoramento', 'consulta');
  insert into public.oss (nome) values ('OSS teste 5');
  insert into public.unidades (nome) values ('Unidade teste 5');
  insert into public.contratos (numero, unidade_id, oss_id)
  values ('T-5/2099', (select id from public.unidades where nome = 'Unidade teste 5'), (select id from public.oss where nome = 'OSS teste 5'))
  returning id into c1;
  insert into public.instrumentos (contrato_id, tipo, numero, vigencia_inicio) values (c1, 'termo_aditivo', '1º', '2099-01-01') returning id into ins;
  insert into public.indicadores (nome_curto, categoria) values ('F5 taxa', 'igq') returning id into ia;
  insert into public.indicadores (nome_curto, categoria) values ('F5 produção', 'quantitativo') returning id into ip;
  insert into public.ficha_versoes (indicador_id, nome, unidade_medida) values (ia, 'Taxa', '%') returning id into va;
  insert into public.ficha_versoes (indicador_id, nome, unidade_medida) values (ip, 'Produção', 'número') returning id into vp;
  insert into public.ficha_componentes (versao_id, tipo_regra, operador, valor, pontos_max, meta_texto)
  values (va, 'tudo_ou_nada', '<=', 20, 100, '≤ 20%') returning id into ca;
  update public.ficha_versoes set status = 'aprovada', aprovado_em = now() where id in (va, vp);
  insert into public.contrato_quadros (contrato_id) values (c1) returning id into q;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem) values (q, ia, va, 1) returning id into qa;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem, meta_mensal, faixas_repasse)
  values (q, ip, vp, 2, 100, '[{"de":85,"inclui_de":true,"ate":null,"pontos":20},{"de":null,"ate":85,"inclui_ate":false,"pontos":0}]')
  returning id into qp;
  update public.contrato_quadros set status = 'contratual', instrumento_id = ins, vigencia_inicio = '2099-01-01' where id = q;

  perform set_config('request.jwt.claims', json_build_object('sub', u_fis, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  t1 := public.abrir_trimestre(c1, 2099, 1);
  for m in select generate_series('2099-01-01'::date, '2099-03-01', interval '1 month')::date loop
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, numerador, denominador)
      values (t1, m, qa, ca, 10, 100);
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, valor) values (t1, m, qp, 120);
  end loop;

  -- T1: lançado mas não validado não aparece no painel
  select count(*) into n from public.monitoramento_resultados('2099-01-01');
  if n <> 0 then raise exception 'T1 falhou: % linhas antes da validação', n; end if; ok := ok + 1;

  -- T2: depois de validado, aparecem os 6 resultados com valor e pontos
  perform public.validar_trimestre(t1, '001/2099');
  select count(*), sum(pontos) into n, x from public.monitoramento_resultados('2099-01-01');
  if n <> 6 or x <> 300 then raise exception 'T2 falhou: % linhas, % pontos', n, x; end if; ok := ok + 1;

  -- T3: em retificação, o painel continua com a versão validada
  perform public.abrir_retificacao(t1, 'teste');
  update public.resultados set numerador = 30 where quadro_item_id = qa and competencia = '2099-02-01';
  select valor into x from public.monitoramento_resultados('2099-01-01') where quadro_item_id = qa and competencia = '2099-02-01';
  if x <> 10 then raise exception 'T3 falhou: mostrou % durante a retificação', x; end if; ok := ok + 1;

  -- T4: revalidado, o painel mostra a correção (30% > 20% → 0 ponto)
  perform public.validar_trimestre(t1, '001/2099');
  select valor, pontos into x, n from public.monitoramento_resultados('2099-01-01') where quadro_item_id = qa and competencia = '2099-02-01';
  if x <> 30 or n <> 0 then raise exception 'T4 falhou: valor % pontos %', x, n; end if; ok := ok + 1;

  -- T5: o filtro de competência funciona
  select count(*) into n from public.monitoramento_resultados('2099-03-01', c1);
  if n <> 2 then raise exception 'T5 falhou: % linhas', n; end if; ok := ok + 1;
  execute 'reset role';

  -- T6: com a área de monitoramento lê; sem nenhum acesso não lê nada; anônimo não executa
  perform set_config('request.jwt.claims', json_build_object('sub', u_mon, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.monitoramento_resultados('2099-01-01');
  execute 'reset role';
  if n <> 6 then raise exception 'T6 falhou: monitoramento leu %', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u_sem, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.monitoramento_resultados('2099-01-01');
  execute 'reset role';
  if n <> 0 then raise exception 'T6 falhou: sem acesso leu %', n; end if;
  execute 'set local role anon';
  begin
    perform public.monitoramento_resultados('2099-01-01');
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T6 falhou: anônimo executou'; end if; ok := ok + 1;

  raise notice 'TODOS OS % TESTES PASSARAM', ok;
end;
$$;

rollback;

select 'TODOS OS 6 TESTES PASSARAM · nada foi gravado no banco' as resultado;
