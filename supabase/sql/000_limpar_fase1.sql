-- =====================================================================
-- Sistema de Metas · Limpeza da Fase 1 (só para o projeto de TESTE)
--
-- Apaga tudo o que o 001_fundacao.sql cria, para rodar o 001 de novo do zero.
-- NÃO apaga os logins em Authentication > Users.
-- Depois desta limpeza: rode 001, depois 002 (com seu e-mail), depois 003.
-- =====================================================================
begin;

drop trigger if exists trg_ao_criar_login on auth.users;

drop table if exists
  public.auditoria, public.calendario, public.contratos, public.unidades,
  public.tipos_servico, public.oss, public.acessos, public.usuarios
  cascade;

drop function if exists
  public.tem_acesso(public.area_sistema, public.nivel_acesso),
  public.eh_admin(),
  public.tem_algum_acesso(),
  public.pode_editar_cadastros(),
  public.ao_criar_login(),
  public.marcar_senha_trocada(),
  public.meu_perfil(),
  public.garantir_um_admin(),
  public.tocar_atualizado_em(),
  public.eh_dia_util(date),
  public.proximo_dia_util(date),
  public.prazo_relatorio(date),
  public.pascoa(int),
  public.gerar_calendario_base(int),
  public.confirmar_data(uuid, public.status_data),
  public.registrar_auditoria()
  cascade;

drop type if exists
  public.area_sistema, public.nivel_acesso, public.abrangencia_data,
  public.status_data, public.modelo_contrato, public.regime_qualidade
  cascade;

commit;

select 'Limpeza concluída. Agora rode o 001_fundacao.sql.' as resultado;
