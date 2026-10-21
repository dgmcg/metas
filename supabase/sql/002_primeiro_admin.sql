-- =====================================================================
-- Sistema de Metas · Fase 1 · Primeiro administrador
--
-- Antes: em Authentication > Users > Add user > Create new user,
-- crie o seu login (e-mail + senha) marcando "Auto Confirm User".
--
-- Depois: troque o e-mail abaixo pelo seu e rode este arquivo no SQL Editor.
-- Ele dá ao seu login edição em todas as áreas, inclusive Admin.
-- =====================================================================
begin;

do $$
declare
  v_email text := 'SEU-EMAIL-AQUI@exemplo.com';   -- <<< troque aqui
  v_id uuid;
begin
  select id into v_id from public.usuarios where lower(email) = lower(v_email);
  if v_id is null then
    raise exception 'Login % não encontrado. Crie o usuário em Authentication > Users antes.', v_email;
  end if;

  update public.usuarios
     set nome = coalesce(nullif(nome, ''), 'Administrador'),
         deve_trocar_senha = false
   where id = v_id;

  insert into public.acessos (usuario_id, area, nivel)
  select v_id, a, 'edicao'
  from unnest(enum_range(null::public.area_sistema)) as a
  on conflict (usuario_id, area) do update set nivel = 'edicao';

  raise notice 'Pronto: % agora é administrador com edição em todas as áreas.', v_email;
end;
$$;

commit;
