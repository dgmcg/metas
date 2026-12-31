-- =====================================================================
-- Sistema de Metas · Fase 4 · Teste da fiscalização e da validação
--
-- Monta contrato, fichas e quadro de mentira DENTRO de uma transação,
-- simula a CTAI lançando e validando um trimestre, confere cálculos,
-- travas e retificação, e no final desfaz tudo (rollback).
--
-- Resultado esperado: uma linha com "TODOS OS 16 TESTES PASSARAM".
-- =====================================================================
begin;

do $$
declare
  u_fis  uuid := gen_random_uuid();   -- edição na fiscalização
  u_cons uuid := gen_random_uuid();   -- consulta no monitoramento
  c1 uuid; ins uuid; q uuid;
  ia uuid; ib uuid; ip uuid; inv uuid; va uuid; vb uuid; vp uuid; vnv uuid;
  ca uuid; cb1 uuid; cb2 uuid;
  qa uuid; qb uuid; qp uuid; qnv uuid;
  t1 uuid; t0 uuid; t1b uuid;
  n int; ok int := 0; falhou boolean; p text[]; x numeric; b boolean; st public.status_trimestre; m date;
begin
  -- Preparação (como dono do banco)
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_fis, 'teste.fis@exemplo.invalid', '{"nome":"Teste fiscal"}'),
    (u_cons, 'teste.cons4@exemplo.invalid', '{"nome":"Teste consulta"}');
  insert into public.acessos values (u_fis, 'fiscalizacao', 'edicao'), (u_cons, 'monitoramento', 'consulta');
  insert into public.oss (nome) values ('OSS teste Fase 4');
  insert into public.unidades (nome) values ('Unidade teste Fase 4');
  insert into public.contratos (numero, unidade_id, oss_id)
  values ('T-004/2099', (select id from public.unidades where nome = 'Unidade teste Fase 4'),
          (select id from public.oss where nome = 'OSS teste Fase 4'))
  returning id into c1;
  insert into public.instrumentos (contrato_id, tipo, numero, vigencia_inicio)
  values (c1, 'termo_aditivo', '1º', '2099-01-01') returning id into ins;

  -- Fichas: A (60 pontos, tudo ou nada ≤ 20%), B (envio 25 + faixas 15), produção valorada e de acompanhamento
  insert into public.indicadores (nome_curto, categoria) values ('F4 A', 'igq') returning id into ia;
  insert into public.indicadores (nome_curto, categoria) values ('F4 B', 'igq') returning id into ib;
  insert into public.indicadores (nome_curto, categoria) values ('F4 produção', 'quantitativo') returning id into ip;
  insert into public.indicadores (nome_curto, categoria) values ('F4 acompanhamento', 'quantitativo') returning id into inv;
  insert into public.ficha_versoes (indicador_id, nome, unidade_medida) values (ia, 'A', '%') returning id into va;
  insert into public.ficha_versoes (indicador_id, nome, unidade_medida) values (ib, 'B', '%') returning id into vb;
  insert into public.ficha_versoes (indicador_id, nome, unidade_medida) values (ip, 'P', 'número') returning id into vp;
  insert into public.ficha_versoes (indicador_id, nome, unidade_medida) values (inv, 'NV', 'Envio de relatório') returning id into vnv;
  insert into public.ficha_componentes (versao_id, tipo_regra, operador, valor, pontos_max, meta_texto)
  values (va, 'tudo_ou_nada', '<=', 20, 60, '≤ 20%') returning id into ca;
  insert into public.ficha_componentes (versao_id, ordem, rotulo, tipo_regra, pontos_max, meta_texto)
  values (vb, 1, 'Envio', 'envio', 25, 'Envio') returning id into cb1;
  insert into public.ficha_componentes (versao_id, ordem, rotulo, tipo_regra, pontos_max, meta_texto, faixas)
  values (vb, 2, 'Taxa', 'faixas', 15, '≥ 90%',
    '[{"de":90,"inclui_de":true,"ate":null,"pontos":15},{"de":80,"inclui_de":true,"ate":90,"inclui_ate":false,"pontos":8},{"de":null,"ate":80,"inclui_ate":false,"pontos":0}]')
  returning id into cb2;
  update public.ficha_versoes set status = 'aprovada', aprovado_em = now() where id in (va, vb, vp, vnv);

  -- Quadro: IGQ 100 pontos, produção valorada (20%) e de acompanhamento; vigente desde 01/01/2099
  insert into public.contrato_quadros (contrato_id) values (c1) returning id into q;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem) values (q, ia, va, 1) returning id into qa;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem) values (q, ib, vb, 2) returning id into qb;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem, meta_mensal, faixas_repasse)
  values (q, ip, vp, 3, 100, '[{"de":85,"inclui_de":true,"ate":null,"pontos":20},{"de":null,"ate":85,"inclui_ate":false,"pontos":0}]')
  returning id into qp;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, ordem, valorado) values (q, inv, vnv, 4, false) returning id into qnv;
  p := public.problemas_quadro(q, ins);
  if cardinality(p) > 0 then raise exception 'Preparação: quadro com pendências: %', p; end if;
  update public.contrato_quadros set status = 'contratual', instrumento_id = ins, vigencia_inicio = '2099-01-01' where id = q;

  -- T1: consulta não abre trimestre nem lança resultado
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.abrir_trimestre(c1, 2099, 1);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T1 falhou: consulta abriu trimestre'; end if; ok := ok + 1;

  -- T2: a fiscalização abre o trimestre (abrir de novo devolve o mesmo)
  perform set_config('request.jwt.claims', json_build_object('sub', u_fis, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  t1 := public.abrir_trimestre(c1, 2099, 1);
  t1b := public.abrir_trimestre(c1, 2099, 1);
  if t1 <> t1b then raise exception 'T2 falhou: trimestre duplicado'; end if; ok := ok + 1;

  -- T3: o que lançar: 3 meses × (A + B envio + B taxa + produção + acompanhamento) = 15
  select count(*) into n from public.itens_do_trimestre(t1);
  if n <> 15 then raise exception 'T3 falhou: % itens a lançar', n; end if; ok := ok + 1;

  -- T4: numerador e denominador viram resultado e pontos (15 ÷ 100 × 100 = 15% ≤ 20% → 60 pontos)
  insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, numerador, denominador)
  values (t1, '2099-01-01', qa, ca, 15, 100);
  select valor, pontos, cumprida into x, n, b from public.resultados where quadro_item_id = qa and competencia = '2099-01-01';
  if x <> 15 or n <> 60 or not b then raise exception 'T4 falhou: valor % pontos % cumprida %', x, n, b; end if; ok := ok + 1;

  -- T5: meta de outra ficha e competência fora do trimestre são recusadas
  begin
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, valor) values (t1, '2099-02-01', qa, cb1, 1);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T5 falhou: meta de outra ficha aceita'; end if;
  begin
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, valor) values (t1, '2099-04-01', qa, ca, 1);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T5 falhou: competência fora do trimestre aceita'; end if; ok := ok + 1;

  -- T6: impossibilitado exige motivo e zera os pontos
  begin
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, situacao) values (t1, '2099-02-01', qa, ca, 'impossibilitado');
    falhou := true;
  exception when check_violation then falhou := false;
  end;
  if falhou then raise exception 'T6 falhou: impossibilitado sem motivo'; end if;
  insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, situacao, motivo)
  values (t1, '2099-02-01', qa, ca, 'impossibilitado', 'nao_enviado');
  select pontos, cumprida into n, b from public.resultados where quadro_item_id = qa and competencia = '2099-02-01';
  if n <> 0 or b then raise exception 'T6 falhou: impossibilitado valeu % pontos', n; end if; ok := ok + 1;

  -- T7: condição da ficha não atendida zera os pontos e exige justificativa
  begin
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, valor, condicao_zera) values (t1, '2099-03-01', qa, ca, 5, true);
    falhou := true;
  exception when check_violation then falhou := false;
  end;
  if falhou then raise exception 'T7 falhou: condição sem justificativa'; end if;
  insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, valor, condicao_zera, justificativa)
  values (t1, '2099-03-01', qa, ca, 5, true, 'Amostra abaixo do mínimo');
  select pontos into n from public.resultados where quadro_item_id = qa and competencia = '2099-03-01';
  if n <> 0 then raise exception 'T7 falhou: valeu % pontos', n; end if; ok := ok + 1;

  -- T8: análise suspensa só na produção
  begin
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, situacao) values (t1, '2099-01-01', qb, cb1, 'suspenso');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T8 falhou: IGQ suspenso aceito'; end if;
  insert into public.resultados (trimestre_id, competencia, quadro_item_id, situacao, justificativa)
  values (t1, '2099-01-01', qp, 'suspenso', 'Glosa SIA/SUS em reapresentação');
  ok := ok + 1;

  -- T9: IGQ de janeiro: A 60 + envio 25 + taxa 85% (8) = 93 → 10% do valor global
  insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, valor) values
    (t1, '2099-01-01', qb, cb1, 1), (t1, '2099-01-01', qb, cb2, 85);
  select pontos, percentual_pago into x, n from public.igq_do_trimestre(t1) where competencia = '2099-01-01';
  if x <> 93 or n <> 10 then raise exception 'T9 falhou: IGQ % pago %', x, n; end if; ok := ok + 1;

  -- T10: com lacunas, não valida; a lista de pendências aponta o que falta
  p := public.pendencias_trimestre(t1);
  if not exists (select 1 from unnest(p) y where y like '02/2099: falta lançar F4 B%') then raise exception 'T10 falhou: %', p; end if;
  begin
    perform public.validar_trimestre(t1, '001/2099');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T10 falhou: validou com pendências'; end if; ok := ok + 1;

  -- T11: completa e valida; fica a fotografia da versão 1
  for m in select generate_series('2099-01-01'::date, '2099-03-01', interval '1 month')::date loop
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, componente_id, valor)
      values (t1, m, qb, cb1, 1), (t1, m, qb, cb2, 95) on conflict do nothing;
    insert into public.resultados (trimestre_id, competencia, quadro_item_id, valor) values (t1, m, qnv, 1) on conflict do nothing;
    if m > '2099-01-01' then
      insert into public.resultados (trimestre_id, competencia, quadro_item_id, valor) values (t1, m, qp, 110) on conflict do nothing;
    end if;
  end loop;
  -- janeiro: a taxa de B já estava lançada com 85
  p := public.pendencias_trimestre(t1);
  if cardinality(p) > 0 then raise exception 'T11 falhou: ainda pendente %', p; end if;
  perform public.validar_trimestre(t1, '001/2099');
  select status into st from public.trimestres where id = t1;
  select count(*) into n from public.trimestre_versoes where trimestre_id = t1 and versao = 1 and jsonb_array_length(resultados) = 15;
  if st <> 'validado' or n <> 1 then raise exception 'T11 falhou: % / fotografia %', st, n; end if; ok := ok + 1;

  -- T12: validado, nada muda (resultado, exclusão, textos)
  begin
    update public.resultados set valor = 50 where quadro_item_id = qp and competencia = '2099-02-01';
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T12 falhou: resultado validado alterado'; end if;
  begin
    delete from public.resultados where trimestre_id = t1;
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T12 falhou: resultado validado apagado'; end if;
  begin
    update public.trimestres set textos = '{"consideracoes":"mudança"}' where id = t1;
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T12 falhou: parecer validado alterado'; end if; ok := ok + 1;

  -- T13: retificação exige motivo, libera a correção e gera a versão 2
  begin
    perform public.abrir_retificacao(t1, ' ');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T13 falhou: retificação sem motivo'; end if;
  perform public.abrir_retificacao(t1, 'Erro de digitação na produção de fevereiro');
  update public.resultados set valor = 105 where quadro_item_id = qp and competencia = '2099-02-01';
  perform public.validar_trimestre(t1, '001/2099');
  select versao into n from public.trimestres where id = t1;
  if n <> 2 or (select count(*) from public.trimestre_versoes where trimestre_id = t1) <> 2 then
    raise exception 'T13 falhou: versão %', n;
  end if; ok := ok + 1;

  -- T14: trimestre sem quadro vigente avisa em vez de validar
  t0 := public.abrir_trimestre(c1, 2098, 4);
  p := public.pendencias_trimestre(t0);
  if not (p[1] like 'Nenhum quadro%') then raise exception 'T14 falhou: %', p; end if; ok := ok + 1;

  -- T15: entrega do relatório: a fiscalização registra; a consulta não
  insert into public.entregas (contrato_id, competencia, data_entrega) values (c1, '2099-01-01', '2099-02-20');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.entregas (contrato_id, competencia, data_entrega) values (c1, '2099-02-01', '2099-03-20');
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  select count(*) into n from public.resultados where trimestre_id = t1;
  execute 'reset role';
  if falhou then raise exception 'T15 falhou: consulta registrou entrega'; end if;
  if n <> 15 then raise exception 'T15 falhou: consulta leu % resultados', n; end if; ok := ok + 1;

  -- T16: auditoria dos lançamentos
  select count(*) into n from public.auditoria where tabela = 'resultados' and usuario_id = u_fis;
  if n < 15 then raise exception 'T16 falhou: auditoria com % registros', n; end if; ok := ok + 1;

  raise notice 'TODOS OS % TESTES PASSARAM', ok;
end;
$$;

rollback;

select 'TODOS OS 16 TESTES PASSARAM · nada foi gravado no banco' as resultado;
