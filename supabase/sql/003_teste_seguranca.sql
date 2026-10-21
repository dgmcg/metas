-- =====================================================================
-- Sistema de Metas · Fase 1 · Teste de segurança
--
-- Cria usuários de mentira DENTRO de uma transação, simula o login de
-- cada um, confere o que cada perfil consegue ver e fazer, e no final
-- desfaz tudo (rollback). Nada fica gravado no banco.
--
-- Resultado esperado: uma linha com "TODOS OS 16 TESTES PASSARAM".
-- Se algum falhar, aparece um erro dizendo qual teste e o que aconteceu,
-- e a linha de sucesso não aparece.
-- =====================================================================
begin;

do $$
declare
  u_sem      uuid := gen_random_uuid();   -- ativo, sem nenhuma área
  u_consulta uuid := gen_random_uuid();   -- consulta só no monitoramento
  u_modelo   uuid := gen_random_uuid();   -- edição na modelagem
  u_admin    uuid := gen_random_uuid();   -- admin de teste
  u_inativo  uuid := gen_random_uuid();   -- admin desativado
  n int;
  ok int := 0;
  falhou boolean;
begin
  -- Preparação (como dono do banco)
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_sem,      'teste.sem@exemplo.invalid',      '{"nome":"Teste sem acesso"}'),
    (u_consulta, 'teste.consulta@exemplo.invalid', '{"nome":"Teste consulta"}'),
    (u_modelo,   'teste.modelo@exemplo.invalid',   '{"nome":"Teste modelagem"}'),
    (u_admin,    'teste.admin@exemplo.invalid',    '{"nome":"Teste admin"}'),
    (u_inativo,  'teste.inativo@exemplo.invalid',  '{"nome":"Teste inativo"}');
  insert into public.acessos values
    (u_consulta, 'monitoramento', 'consulta'),
    (u_modelo,   'modelagem',     'edicao'),
    (u_admin,    'admin',         'edicao'),
    (u_inativo,  'admin',         'edicao');
  update public.usuarios set ativo = false where id = u_inativo;
  insert into public.oss (nome) values ('OSS de teste (será desfeita)');

  -- T1: visitante sem login não lê tabela nenhuma
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  begin
    perform count(*) from public.usuarios;
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T1 falhou: visitante sem login conseguiu ler usuarios'; end if;
  ok := ok + 1;

  -- T2 a T5: usuário ativo SEM área só enxerga o próprio cadastro
  perform set_config('request.jwt.claims', json_build_object('sub', u_sem, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.usuarios;   if n <> 1 then raise exception 'T2 falhou: sem acesso viu % usuários', n; end if; ok := ok + 1;
  select count(*) into n from public.oss;        if n <> 0 then raise exception 'T3 falhou: sem acesso viu % OSS', n; end if; ok := ok + 1;
  select count(*) into n from public.calendario; if n <> 0 then raise exception 'T4 falhou: sem acesso viu % datas', n; end if; ok := ok + 1;
  select count(*) into n from public.auditoria;  if n <> 0 then raise exception 'T5 falhou: sem acesso viu % registros de auditoria', n; end if; ok := ok + 1;
  execute 'reset role';

  -- T6 a T8: consulta no monitoramento lê cadastros, mas não altera nem vê auditoria
  perform set_config('request.jwt.claims', json_build_object('sub', u_consulta, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.oss;       if n < 1 then raise exception 'T6 falhou: consulta não leu OSS'; end if; ok := ok + 1;
  begin
    insert into public.oss (nome) values ('Invasão de consulta');
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  if falhou then raise exception 'T7 falhou: perfil consulta conseguiu incluir OSS'; end if; ok := ok + 1;
  select count(*) into n from public.auditoria; if n <> 0 then raise exception 'T8 falhou: consulta viu auditoria'; end if; ok := ok + 1;
  execute 'reset role';

  -- T9 a T11: edição na modelagem inclui cadastro, mas não exclui nem mexe em acessos
  perform set_config('request.jwt.claims', json_build_object('sub', u_modelo, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.oss (nome) values ('OSS incluída pela modelagem');
  ok := ok + 1;                                                                             -- T9
  delete from public.oss where nome = 'OSS de teste (será desfeita)';
  get diagnostics n = row_count; if n <> 0 then raise exception 'T10 falhou: modelagem excluiu OSS'; end if; ok := ok + 1;
  begin
    insert into public.acessos values (u_modelo, 'admin', 'edicao');
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  if falhou then raise exception 'T11 falhou: modelagem se deu acesso de admin'; end if; ok := ok + 1;
  execute 'reset role';

  -- T12 a T14: admin vê todos, concede acesso, mas não altera e-mail pela tela
  perform set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.usuarios; if n < 5 then raise exception 'T12 falhou: admin viu só % usuários', n; end if; ok := ok + 1;
  insert into public.acessos values (u_sem, 'acervo', 'consulta');
  select count(*) into n from public.auditoria where tabela = 'acessos' and usuario_id = u_admin;
  if n < 1 then raise exception 'T13 falhou: auditoria não registrou a ação do admin'; end if; ok := ok + 1;
  begin
    update public.usuarios set email = 'trocado@exemplo.invalid' where id = u_sem;
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  if falhou then raise exception 'T14 falhou: admin alterou e-mail direto na tabela'; end if; ok := ok + 1;
  execute 'reset role';

  -- T15: admin DESATIVADO não lê nada
  perform set_config('request.jwt.claims', json_build_object('sub', u_inativo, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.oss; if n <> 0 then raise exception 'T15 falhou: usuário desativado leu OSS'; end if; ok := ok + 1;
  execute 'reset role';

  -- T16: ninguém apaga a auditoria
  perform set_config('request.jwt.claims', json_build_object('sub', u_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    delete from public.auditoria;
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T16 falhou: auditoria pôde ser apagada'; end if; ok := ok + 1;

  raise notice 'TODOS OS % TESTES PASSARAM', ok;
end;
$$;

rollback;

select 'TODOS OS 16 TESTES PASSARAM · nada foi gravado no banco' as resultado;
