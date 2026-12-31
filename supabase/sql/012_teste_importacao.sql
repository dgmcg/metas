-- =====================================================================
-- Sistema de Metas · Fase 4b · Teste da importação de pareceres
--
-- Monta um contrato de mentira DENTRO de uma transação, simula a CTAI
-- guardando um parecer importado e confere permissões, travas, busca e
-- auditoria. No final desfaz tudo (rollback).
--
-- Resultado esperado: uma linha com "TODOS OS 10 TESTES PASSARAM".
-- =====================================================================
begin;

do $$
declare
  u_fis  uuid := gen_random_uuid();
  u_cons uuid := gen_random_uuid();
  c1 uuid; t1 uuid; pid uuid;
  h text := repeat('ab', 32);
  n int; ok int := 0; falhou boolean; tx text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_fis, 'teste.imp@exemplo.invalid', '{"nome":"Teste importação"}'),
    (u_cons, 'teste.imp.cons@exemplo.invalid', '{"nome":"Teste consulta"}');
  insert into public.acessos values (u_fis, 'fiscalizacao', 'edicao'), (u_cons, 'fiscalizacao', 'consulta');
  insert into public.oss (nome) values ('OSS teste 4b');
  insert into public.unidades (nome) values ('Unidade teste 4b');
  insert into public.contratos (numero, unidade_id, oss_id)
  values ('T-4B/2099', (select id from public.unidades where nome = 'Unidade teste 4b'),
          (select id from public.oss where nome = 'OSS teste 4b'))
  returning id into c1;

  perform set_config('request.jwt.claims', json_build_object('sub', u_fis, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  t1 := public.abrir_trimestre(c1, 2099, 1);

  -- T1: a fiscalização guarda o parecer importado (com autor automático)
  insert into public.pareceres_importados (trimestre_id, arquivo_nome, arquivo_hash, paginas, numero_parecer, texto, extraido)
  values (t1, 'Parecer_CTAI_001.pdf', h, 12, '001/2099', 'Análise da reinternação hospitalar e da taxa de satisfação do usuário.', '[{"codigo":"3.1"}]')
  returning id into pid;
  select count(*) into n from public.pareceres_importados where id = pid and importado_por = u_fis;
  if n <> 1 then raise exception 'T1 falhou'; end if; ok := ok + 1;

  -- T2: o mesmo arquivo não entra duas vezes no mesmo trimestre
  begin
    insert into public.pareceres_importados (trimestre_id, arquivo_nome, arquivo_hash, paginas) values (t1, 'copia.pdf', h, 12);
    falhou := true;
  exception when unique_violation then falhou := false;
  end;
  if falhou then raise exception 'T2 falhou: arquivo duplicado aceito'; end if; ok := ok + 1;

  -- T3: impressão digital inválida é recusada
  begin
    insert into public.pareceres_importados (trimestre_id, arquivo_nome, arquivo_hash, paginas) values (t1, 'x.pdf', 'abc', 1);
    falhou := true;
  exception when check_violation then falhou := false;
  end;
  if falhou then raise exception 'T3 falhou: hash inválido aceito'; end if; ok := ok + 1;

  -- T4: ninguém escolhe o autor da importação
  begin
    insert into public.pareceres_importados (trimestre_id, arquivo_nome, arquivo_hash, paginas, importado_por)
    values (t1, 'y.pdf', repeat('cd', 32), 1, u_cons);
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  if falhou then raise exception 'T4 falhou: autor forjado'; end if; ok := ok + 1;

  -- T5: não há alteração depois de gravado
  begin
    update public.pareceres_importados set numero_parecer = '999/2099' where id = pid;
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  if falhou then raise exception 'T5 falhou: parecer importado alterado'; end if; ok := ok + 1;

  -- T6: a busca encontra o termo
  select count(*) into n from public.buscar_pareceres('reinternação');
  if n <> 1 then raise exception 'T6 falhou: busca achou %', n; end if; ok := ok + 1;

  -- T7: consulta lê, mas não grava nem exclui
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.pareceres_importados where trimestre_id = t1;
  begin
    insert into public.pareceres_importados (trimestre_id, arquivo_nome, arquivo_hash, paginas) values (t1, 'z.pdf', repeat('ef', 32), 1);
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  delete from public.pareceres_importados where id = pid;
  execute 'reset role';
  if n <> 1 then raise exception 'T7 falhou: consulta leu %', n; end if;
  if falhou then raise exception 'T7 falhou: consulta gravou'; end if;
  select count(*) into n from public.pareceres_importados where id = pid;
  if n <> 1 then raise exception 'T7 falhou: consulta excluiu'; end if; ok := ok + 1;

  -- T8: trimestre validado não recebe nem perde parecer importado
  update public.trimestres set status = 'validado', versao = 1 where id = t1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_fis, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.pareceres_importados (trimestre_id, arquivo_nome, arquivo_hash, paginas) values (t1, 'w.pdf', repeat('aa', 32), 1);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T8 falhou: validado recebeu parecer'; end if;
  begin
    delete from public.pareceres_importados where id = pid;
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T8 falhou: validado perdeu parecer'; end if; ok := ok + 1;
  execute 'reset role';

  -- T9: em retificação, a fiscalização pode excluir o parecer importado
  update public.trimestres set status = 'em_retificacao', justificativa_retificacao = 'teste' where id = t1;
  perform set_config('request.jwt.claims', json_build_object('sub', u_fis, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.pareceres_importados where id = pid;
  execute 'reset role';
  select count(*) into n from public.pareceres_importados where id = pid;
  if n <> 0 then raise exception 'T9 falhou'; end if; ok := ok + 1;

  -- T10: a auditoria guarda o tamanho do texto, não o conteúdo
  select depois ->> 'texto' into tx from public.auditoria
   where tabela = 'pareceres_importados' and operacao = 'INSERT' and registro_id = pid::text;
  if tx is distinct from '[70 caracteres]' then raise exception 'T10 falhou: %', tx; end if; ok := ok + 1;

  raise notice 'TODOS OS % TESTES PASSARAM', ok;
end;
$$;

rollback;

select 'TODOS OS 10 TESTES PASSARAM · nada foi gravado no banco' as resultado;
