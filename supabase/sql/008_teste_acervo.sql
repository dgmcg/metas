-- =====================================================================
-- Sistema de Metas · Fase 3 · Teste do acervo e do quadro de indicadores
--
-- Cria contrato, instrumentos, fichas e quadros de mentira DENTRO de uma
-- transação, simula cada perfil, confere permissões, formalização e
-- vigências, e no final desfaz tudo (rollback). Nada fica gravado.
--
-- Resultado esperado: uma linha com "TODOS OS 16 TESTES PASSARAM".
-- =====================================================================
begin;

do $$
declare
  u_acervo uuid := gen_random_uuid();   -- edição no acervo
  u_mod    uuid := gen_random_uuid();   -- edição na modelagem
  u_cons   uuid := gen_random_uuid();   -- consulta no monitoramento
  v_oss uuid; v_uni uuid; c1 uuid; c2 uuid;
  i_ta1 uuid; i_ta2 uuid; i_ta0 uuid; i_outro uuid;
  ia uuid; ib uuid; iq uuid; fa uuid; fb uuid; fq uuid; fb_rasc uuid;
  q1 uuid; q2 uuid; q3 uuid;
  n int; ok int := 0; falhou boolean; p text[]; st public.status_quadro; t text; d date;
begin
  -- Preparação (como dono do banco)
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_acervo, 'teste.acervo@exemplo.invalid', '{"nome":"Teste acervo"}'),
    (u_mod,    'teste.mod3@exemplo.invalid',   '{"nome":"Teste modelagem"}'),
    (u_cons,   'teste.cons3@exemplo.invalid',  '{"nome":"Teste consulta"}');
  insert into public.acessos values
    (u_acervo, 'acervo', 'edicao'), (u_mod, 'modelagem', 'edicao'), (u_cons, 'monitoramento', 'consulta');
  insert into public.oss (nome) values ('OSS de teste da Fase 3') returning id into v_oss;
  insert into public.unidades (nome) values ('Unidade de teste da Fase 3') returning id into v_uni;
  insert into public.contratos (numero, unidade_id, oss_id) values ('T-001/2099', v_uni, v_oss) returning id into c1;
  insert into public.contratos (numero, unidade_id, oss_id) values ('T-002/2099', v_uni, v_oss) returning id into c2;

  -- duas fichas do IGQ (60 + 40 pontos) e uma de produção, aprovadas
  insert into public.indicadores (nome_curto, categoria) values ('Teste IGQ A', 'igq') returning id into ia;
  insert into public.indicadores (nome_curto, categoria) values ('Teste IGQ B', 'igq') returning id into ib;
  insert into public.indicadores (nome_curto, categoria) values ('Teste produção', 'quantitativo') returning id into iq;
  insert into public.ficha_versoes (indicador_id, nome) values (ia, 'A') returning id into fa;
  insert into public.ficha_versoes (indicador_id, nome) values (ib, 'B') returning id into fb;
  insert into public.ficha_versoes (indicador_id, nome) values (iq, 'Q') returning id into fq;
  insert into public.ficha_componentes (versao_id, tipo_regra, pontos_max, meta_texto) values
    (fa, 'envio', 60, 'Envio'), (fb, 'envio', 40, 'Envio');
  update public.ficha_versoes set status = 'aprovada', aprovado_em = now() where id in (fa, fb, fq);
  insert into public.ficha_versoes (indicador_id, nome) values (ib, 'B v2') returning id into fb_rasc;

  -- T1: consulta lê o acervo, mas não inclui instrumento
  perform set_config('request.jwt.claims', json_build_object('sub', u_cons, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.contratos; if n < 2 then raise exception 'T1 falhou: consulta não leu contratos'; end if;
  begin
    insert into public.instrumentos (contrato_id, tipo, numero) values (c1, 'termo_aditivo', '99º');
    falhou := true;
  exception when insufficient_privilege then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T1 falhou: consulta incluiu instrumento'; end if; ok := ok + 1;

  -- T2: acervo inclui instrumentos; autoria registrada
  perform set_config('request.jwt.claims', json_build_object('sub', u_acervo, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.instrumentos (contrato_id, tipo, numero, vigencia_inicio, objeto, texto, arquivo_hash, link_documento, altera_metas)
  values (c1, 'termo_aditivo', '1º', '2099-01-01', 'Atualização dos indicadores',
          'CLÁUSULA PRIMEIRA. Intervalo de substituição de leitos passa a compor o índice.',
          repeat('a', 64), 'https://sei.pe.gov.br/exemplo', true)
  returning id into i_ta1;
  insert into public.instrumentos (contrato_id, tipo, numero, vigencia_inicio) values (c1, 'termo_aditivo', '2º', '2099-07-01') returning id into i_ta2;
  insert into public.instrumentos (contrato_id, tipo, numero, vigencia_inicio) values (c1, 'contrato', '', '2098-01-01') returning id into i_ta0;
  insert into public.instrumentos (contrato_id, tipo, numero, vigencia_inicio) values (c2, 'termo_aditivo', '1º', '2099-01-01') returning id into i_outro;
  select count(*) into n from public.instrumentos where id = i_ta1 and criado_por = u_acervo;
  if n <> 1 then raise exception 'T2 falhou: autoria não registrada'; end if; ok := ok + 1;

  -- T3: link sem https e número repetido são recusados
  begin
    insert into public.instrumentos (contrato_id, tipo, numero, link_documento) values (c1, 'apostilamento', '1º', 'http://inseguro');
    falhou := true;
  exception when check_violation then falhou := false;
  end;
  if falhou then raise exception 'T3 falhou: link sem https aceito'; end if;
  begin
    insert into public.instrumentos (contrato_id, tipo, numero) values (c1, 'termo_aditivo', '1º');
    falhou := true;
  exception when unique_violation then falhou := false;
  end;
  if falhou then raise exception 'T3 falhou: número repetido aceito'; end if; ok := ok + 1;

  -- T4: busca no texto de todos os instrumentos
  select count(*), max(trecho) into n, t from public.buscar_acervo('intervalo de substituição');
  if n <> 1 or t not like '%«%' then raise exception 'T4 falhou: busca trouxe % (%)', n, t; end if; ok := ok + 1;

  -- T5: acervo sem modelagem não monta quadro
  begin
    perform public.novo_quadro(c1);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T5 falhou: acervo criou quadro'; end if; ok := ok + 1;

  -- T6: modelagem cria o quadro (versão 1, rascunho) e a conferência aponta as pendências
  perform set_config('request.jwt.claims', json_build_object('sub', u_mod, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  q1 := public.novo_quadro(c1);
  select status into st from public.contrato_quadros where id = q1;
  if st <> 'rascunho' then raise exception 'T6 falhou: quadro nasceu %', st; end if;
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id) values (q1, ia, fa), (q1, ib, fb_rasc);
  p := public.problemas_quadro(q1, i_ta1);
  if not exists (select 1 from unnest(p) x where x like '%não está aprovada%') then raise exception 'T6 falhou: ficha não aprovada passou (%)', p; end if;
  ok := ok + 1;

  -- T7: item com versão de outro indicador é recusado
  begin
    insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id) values (q1, iq, fa);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T7 falhou: versão de outro indicador aceita'; end if; ok := ok + 1;

  -- T8: produção exige meta mensal e faixas somando 20%
  insert into public.quadro_itens (quadro_id, indicador_id, ficha_versao_id, meta_mensal, faixas_repasse)
  values (q1, iq, fq, 100, '[{"de":85,"inclui_de":true,"ate":null,"pontos":15}]');
  p := public.problemas_quadro(q1);
  if not exists (select 1 from unnest(p) x where x like '%somam 15%') then raise exception 'T8 falhou: soma da produção não conferida (%)', p; end if;
  update public.quadro_itens set faixas_repasse = '[{"de":85,"inclui_de":true,"ate":null,"pontos":20},{"de":null,"ate":85,"inclui_ate":false,"pontos":0}]'
   where quadro_id = q1 and indicador_id = iq;
  ok := ok + 1;

  -- T9: com pendências, não formaliza; com instrumento de outro contrato, também não
  begin
    perform public.formalizar_quadro(q1, i_ta1);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T9 falhou: formalizou com ficha não aprovada'; end if;
  update public.quadro_itens set ficha_versao_id = fb where quadro_id = q1 and indicador_id = ib;
  begin
    perform public.formalizar_quadro(q1, i_outro);
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T9 falhou: formalizou com instrumento de outro contrato'; end if; ok := ok + 1;

  -- T10: formaliza com o 1º TA: vira contratual, com a vigência do instrumento
  perform public.formalizar_quadro(q1, i_ta1);
  select status, vigencia_inicio into st, d from public.contrato_quadros where id = q1;
  if st <> 'contratual' or d <> '2099-01-01' then raise exception 'T10 falhou: % %', st, d; end if; ok := ok + 1;

  -- T11: quadro contratual não se altera (nem seus itens)
  begin
    update public.quadro_itens set meta_mensal = 999 where quadro_id = q1 and indicador_id = iq;
    falhou := true;
  exception when raise_exception then falhou := false;
  end;
  if falhou then raise exception 'T11 falhou: item de quadro contratual alterado'; end if;
  update public.contrato_quadros set observacoes = 'mudança escondida' where id = q1;
  get diagnostics n = row_count; if n <> 0 then raise exception 'T11 falhou: quadro contratual alterado'; end if; ok := ok + 1;

  -- T12: nova versão copia os itens; formalizada com o 2º TA, a anterior passa a "substituído" até a véspera
  q2 := public.novo_quadro(c1);
  select count(*) into n from public.quadro_itens where quadro_id = q2; if n <> 3 then raise exception 'T12 falhou: % itens copiados', n; end if;
  perform public.formalizar_quadro(q2, i_ta2);
  select status, vigencia_fim into st, d from public.contrato_quadros where id = q1;
  if st <> 'substituido' or d <> '2099-06-30' then raise exception 'T12 falhou: anterior ficou % até %', st, d; end if; ok := ok + 1;

  -- T13: quadro vigente em cada competência
  if public.quadro_vigente(c1, '2099-03-01') <> q1 or public.quadro_vigente(c1, '2099-07-01') <> q2
     or public.quadro_vigente(c1, '2098-06-01') is not null then
    raise exception 'T13 falhou: quadro vigente errado';
  end if; ok := ok + 1;

  -- T14: quadro histórico (contrato original) entra antes e o mais recente continua contratual
  q3 := public.novo_quadro(c1);
  perform public.formalizar_quadro(q3, i_ta0);
  select status, vigencia_fim into st, d from public.contrato_quadros where id = q3;
  if st <> 'substituido' or d <> '2098-12-31' then raise exception 'T14 falhou: histórico ficou % até %', st, d; end if;
  select status into st from public.contrato_quadros where id = q2;
  if st <> 'contratual' then raise exception 'T14 falhou: o mais recente ficou %', st; end if;
  if public.quadro_vigente(c1, '2098-06-01') <> q3 then raise exception 'T14 falhou: vigência histórica'; end if;
  ok := ok + 1;
  execute 'reset role';

  -- T15: instrumento que formalizou um quadro não pode ser apagado
  perform set_config('request.jwt.claims', json_build_object('sub', u_acervo, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    delete from public.instrumentos where id = i_ta1;
    falhou := true;
  exception when foreign_key_violation then falhou := false;
  end;
  execute 'reset role';
  if falhou then raise exception 'T15 falhou: instrumento em uso apagado'; end if; ok := ok + 1;

  -- T16: a auditoria registra o instrumento sem copiar o texto inteiro
  select depois ->> 'texto' into t from public.auditoria where tabela = 'instrumentos' and registro_id = i_ta1::text and operacao = 'INSERT';
  if t is null or t not like '[% caracteres]' then raise exception 'T16 falhou: auditoria guardou %', t; end if;
  select count(*) into n from public.auditoria where tabela = 'contrato_quadros';
  if n < 3 then raise exception 'T16 falhou: auditoria dos quadros'; end if; ok := ok + 1;

  raise notice 'TODOS OS % TESTES PASSARAM', ok;
end;
$$;

rollback;

select 'TODOS OS 16 TESTES PASSARAM · nada foi gravado no banco' as resultado;
