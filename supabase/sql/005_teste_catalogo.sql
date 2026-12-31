-- =====================================================================
-- Sistema de Metas · Fase 2 · Teste do catálogo e da aprovação dupla
--
-- Cria usuários e fichas de mentira DENTRO de uma transação, simula cada
-- perfil, confere permissões, fluxo de aprovação e cálculo de pontos,
-- e no final desfaz tudo (rollback). Nada fica gravado no banco.
--
-- Resultado esperado: uma linha com "TODOS OS 20 TESTES PASSARAM".
-- =====================================================================
begin;

do $$
declare
  u_mod   uuid := gen_random_uuid();   -- edição na modelagem
  u_cons  uuid := gen_random_uuid();   -- consulta no monitoramento
  u_ger   uuid := gen_random_uuid();   -- Gerente de Processos
  u_coord uuid := gen_random_uuid();   -- Coordenação de Modelagem Técnica
  u_dupla uuid := gen_random_uuid();   -- responde pelas duas funções
  g uuid; ind uuid; v1 uuid; v2 uuid; c1 uuid;
  n int; ok int := 0; falhou boolean; st public.status_ficha; p text[]; comp public.ficha_componentes;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_mod,   'teste.mod@exemplo.invalid',   '{"nome":"Teste modelagem"}'),
    (u_cons,  'teste.cons@exemplo.invalid',  '{"nome":"Teste consulta"}'),
    (u_ger,   'teste.ger@exemplo.invalid',   '{"nome":"Teste gerente"}'),
    (u_coord, 'teste.coord@exemplo.invalid', '{"nome":"Teste coordenação"}'),
    (u_dupla, 'teste.dupla@exemplo.invalid', '{"nome":"Teste duas funções"}');
  insert into public.acessos values
    (u_mod, 'modelagem', 'edicao'), (u_cons, 'monitoramento', 'consulta'),
    (u_ger, 'modelagem', 'consulta'), (u_coord, 'modelagem', 'consulta'), (u_dupla, 'modelagem', 'consulta');
  insert into public.funcoes_aprovacao values
    (u_ger, 'gerente_processos'), (u_coord, 'coordenacao_modelagem'),
    (u_dupla, 'gerente_processos'), (u_dupla, 'coordenacao_modelagem');
  select id into g from public.grupos_indicador order by ordem limit 1;

  -- T1: consulta lê o catálogo, mas não cria indicador
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.grupos_indicador; if n < 1 then raise exception 'T1 falhou: consulta não leu os grupos'; end if;
  begin
    insert into public.indicadores (nome_curto) values ('Invasão');
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T1 falhou: consulta criou indicador'; end if; ok := ok + 1;

  -- T2: modelagem cria indicador e ficha; a versão nasce 1, em rascunho
  perform set_config('request.jwt.claims', json_build_object('sub', u_mod, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.indicadores (nome_curto, grupo_id) values ('Indicador de teste', g) returning id into ind;
  insert into public.ficha_versoes (indicador_id, nome) values (ind, 'Indicador de teste') returning id into v1;
  select status into st from public.ficha_versoes where id = v1;
  select versao into n from public.ficha_versoes where id = v1;
  if st <> 'rascunho' or n <> 1 then raise exception 'T2 falhou: versão nasceu % / %', n, st; end if; ok := ok + 1;

  -- T3: ninguém muda a situação direto na tabela
  begin
    update public.ficha_versoes set status = 'aprovada' where id = v1;
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  if falhou then raise exception 'T3 falhou: situação alterada direto na tabela'; end if; ok := ok + 1;

  -- T4: ficha incompleta não vai para aprovação
  begin
    perform public.enviar_ficha(v1);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T4 falhou: ficha incompleta foi enviada'; end if; ok := ok + 1;

  -- T5: faixas sobrepostas são apontadas
  update public.ficha_versoes set objetivo = 'Testar', conceituacao = 'Teste', metodo_calculo = 'N / D x 100',
         unidade_medida = '%', polaridade = 'maior_melhor', fonte_verificacao = 'SIMAS' where id = v1;
  insert into public.ficha_componentes (versao_id, tipo_regra, pontos_max, meta_texto, faixas)
  values (v1, 'faixas', 8, '≥ 90%',
          '[{"de":90,"inclui_de":true,"ate":null,"pontos":8},{"de":80,"inclui_de":true,"ate":90,"inclui_ate":true,"pontos":4},{"de":null,"ate":80,"inclui_ate":false,"pontos":0}]')
  returning id into c1;
  p := public.problemas_ficha(v1);
  if not exists (select 1 from unnest(p) x where x like '%sobrepõem%') then
    raise exception 'T5 falhou: sobreposição não apontada (%)', p;
  end if; ok := ok + 1;

  -- T6: ficha completa vai para aprovação
  update public.ficha_componentes
     set faixas = '[{"de":90,"inclui_de":true,"ate":null,"pontos":8},{"de":80,"inclui_de":true,"ate":90,"inclui_ate":false,"pontos":4},{"de":null,"ate":80,"inclui_ate":false,"pontos":0}]'
   where id = c1;
  perform public.enviar_ficha(v1);
  select status into st from public.ficha_versoes where id = v1;
  if st <> 'em_aprovacao' then raise exception 'T6 falhou: situação %', st; end if; ok := ok + 1;

  -- T7: em aprovação, a ficha não pode ser editada
  begin
    update public.ficha_versoes set nome = 'Mudança escondida' where id = v1;
    get diagnostics n = row_count;
    falhou := n > 0;
  exception when insufficient_privilege or raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T7 falhou: ficha em aprovação foi editada'; end if; ok := ok + 1;

  -- T8: a meta também não pode mudar em aprovação
  begin
    update public.ficha_componentes set pontos_max = 10 where id = c1;
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T8 falhou: meta alterada em aprovação'; end if; ok := ok + 1;

  -- T9: quem não tem função de aprovação não aprova
  perform set_config('request.jwt.claims', json_build_object('sub', u_mod, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.decidir_ficha(v1, 'gerente_processos', 'aprovada');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T9 falhou: usuário sem função aprovou'; end if; ok := ok + 1;

  -- T10: a pessoa com as duas funções aprova uma, mas não as duas
  perform set_config('request.jwt.claims', json_build_object('sub', u_dupla, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  st := public.decidir_ficha(v1, 'gerente_processos', 'aprovada');
  if st <> 'em_aprovacao' then raise exception 'T10 falhou: uma aprovação bastou (%)', st; end if;
  begin
    perform public.decidir_ficha(v1, 'coordenacao_modelagem', 'aprovada');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T10 falhou: mesma pessoa aprovou pelas duas funções'; end if; ok := ok + 1;

  -- T11: a função que já decidiu não decide de novo na mesma rodada
  perform set_config('request.jwt.claims', json_build_object('sub', u_ger, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.decidir_ficha(v1, 'gerente_processos', 'aprovada');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T11 falhou: função decidiu duas vezes'; end if; ok := ok + 1;

  -- T12: com a segunda função, a ficha fica aprovada
  perform set_config('request.jwt.claims', json_build_object('sub', u_coord, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  st := public.decidir_ficha(v1, 'coordenacao_modelagem', 'aprovada', 'De acordo.');
  if st <> 'aprovada' then raise exception 'T12 falhou: situação %', st; end if;
  select count(*) into n from public.ficha_versoes where id = v1 and aprovado_em is not null;
  if n <> 1 then raise exception 'T12 falhou: data de aprovação vazia'; end if; ok := ok + 1;
  execute 'reset role';

  -- T13: ficha aprovada não se apaga
  perform set_config('request.jwt.claims', json_build_object('sub', u_mod, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.ficha_versoes where id = v1;
  get diagnostics n = row_count; if n <> 0 then raise exception 'T13 falhou: ficha aprovada apagada'; end if; ok := ok + 1;

  -- T14: nova versão copia a ficha e a meta; só uma versão aberta por vez
  v2 := public.nova_versao_ficha(ind);
  select versao into n from public.ficha_versoes where id = v2; if n <> 2 then raise exception 'T14 falhou: versão %', n; end if;
  select count(*) into n from public.ficha_componentes where versao_id = v2; if n <> 1 then raise exception 'T14 falhou: meta não copiada'; end if;
  begin
    perform public.nova_versao_ficha(ind);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T14 falhou: duas versões abertas'; end if; ok := ok + 1;

  -- T15: versão nova exige o motivo da mudança
  p := public.problemas_ficha(v2);
  if not exists (select 1 from unnest(p) x where x like '%mudou%') then raise exception 'T15 falhou: motivo não exigido'; end if;
  update public.ficha_versoes set motivo_alteracao = 'Ajuste de faixa', nome = 'Indicador de teste (v2)' where id = v2;
  perform public.enviar_ficha(v2);
  execute 'reset role'; ok := ok + 1;

  -- T16: devolver exige explicação e volta a ficha para rascunho
  perform set_config('request.jwt.claims', json_build_object('sub', u_ger, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.decidir_ficha(v2, 'gerente_processos', 'devolvida', '  ');
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T16 falhou: devolução sem explicação'; end if;
  st := public.decidir_ficha(v2, 'gerente_processos', 'devolvida', 'Rever a faixa intermediária.');
  if st <> 'rascunho' then raise exception 'T16 falhou: situação %', st; end if;
  execute 'reset role'; ok := ok + 1;

  -- T17: nova rodada; ao aprovar a v2, a v1 passa a "substituída" e continua no histórico
  perform set_config('request.jwt.claims', json_build_object('sub', u_mod, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.enviar_ficha(v2);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_ger, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.decidir_ficha(v2, 'gerente_processos', 'aprovada');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_coord, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.decidir_ficha(v2, 'coordenacao_modelagem', 'aprovada');
  select status into st from public.ficha_versoes where id = v1;
  if st <> 'substituida' then raise exception 'T17 falhou: v1 ficou %', st; end if;
  select status into st from public.ficha_versoes where id = v2;
  if st <> 'aprovada' then raise exception 'T17 falhou: v2 ficou %', st; end if;
  execute 'reset role'; ok := ok + 1;

  -- T18: consulta não registra decisões direto na tabela
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.ficha_aprovacoes (versao_id, rodada, funcao, usuario_id, decisao)
    values (v2, 9, 'gerente_processos', u_cons, 'aprovada');
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T18 falhou: decisão gravada direto na tabela'; end if; ok := ok + 1;

  -- T19: cálculo de pontos (faixas, tudo ou nada, envio)
  select * into comp from public.ficha_componentes where id = c1;
  if public.pontos_componente(comp, 95) <> 8 or public.pontos_componente(comp, 90) <> 8
     or public.pontos_componente(comp, 89.9) <> 4 or public.pontos_componente(comp, 79.99) <> 0
     or public.pontos_componente(comp, null) <> 0 then
    raise exception 'T19 falhou: faixas calcularam errado';
  end if;
  comp.tipo_regra := 'tudo_ou_nada'; comp.operador := '<='; comp.valor := 20; comp.pontos_max := 5;
  if public.pontos_componente(comp, 20) <> 5 or public.pontos_componente(comp, 20.01) <> 0 then
    raise exception 'T19 falhou: tudo ou nada calculou errado';
  end if;
  comp.tipo_regra := 'envio';
  if public.pontos_componente(comp, 1) <> 5 or public.pontos_componente(comp, 0) <> 0 then
    raise exception 'T19 falhou: envio calculou errado';
  end if;
  ok := ok + 1;

  -- T20: a auditoria registrou as decisões
  select count(*) into n from public.auditoria where tabela = 'ficha_aprovacoes';
  if n < 5 then raise exception 'T20 falhou: auditoria registrou % decisões', n; end if; ok := ok + 1;

  raise notice 'TODOS OS % TESTES PASSARAM', ok;
end;
$$;

rollback;

select 'TODOS OS 20 TESTES PASSARAM · nada foi gravado no banco' as resultado;
