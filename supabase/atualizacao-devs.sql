-- ============================================================
-- DEVLUDIX - ATUALIZAÇÃO: CONTA DE CADA DEV + QUEM PUBLICOU
-- Rode este arquivo no Supabase > SQL Editor se você já tinha
-- rodado o schema.sql antes. Pode rodar mais de uma vez.
--
-- O que muda:
-- 1. Cada dev só lê e altera o próprio nome em dev_users.
-- 2. Ninguém troca o e-mail de login pela tabela dev_users.
--    A senha continua sendo só da própria conta no Supabase Auth.
-- 3. Todo projeto guarda quem publicou: nome e e-mail.
-- 4. Quem publicou não pode ser trocado na edição, nem pelo
--    outro dev. A última edição fica registrada separada.
-- ============================================================

-- ---------- QUEM PUBLICOU CADA PROJETO ----------
alter table public.games
  add column if not exists publisher_email text not null default '',
  add column if not exists publisher_name text not null default '',
  add column if not exists updated_by_email text not null default '',
  add column if not exists updated_by_name text not null default '';

-- Projetos antigos: usa o campo owner que já existia.
update public.games
set publisher_name = owner
where publisher_name = '' and owner <> '';

update public.games
set publisher_name = 'DevLudix'
where publisher_name = '';

update public.games
set owner = publisher_name
where owner is distinct from publisher_name;

-- Se o nome antigo bater com um dev autorizado, liga o e-mail dele.
update public.games g
set publisher_email = d.email
from public.dev_users d
where g.publisher_email = ''
  and lower(d.name) = lower(g.publisher_name);

-- ---------- CADA DEV SÓ MEXE NA PRÓPRIA CONTA ----------
alter table public.dev_users enable row level security;

drop policy if exists "devs leem dev_users" on public.dev_users;
drop policy if exists "dev le apenas o proprio perfil" on public.dev_users;
create policy "dev le apenas o proprio perfil"
on public.dev_users for select
to authenticated
using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

drop policy if exists "dev edita apenas o proprio nome" on public.dev_users;
create policy "dev edita apenas o proprio nome"
on public.dev_users for update
to authenticated
using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
with check (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

-- Só a coluna name pode ser alterada pelo site.
-- E-mail, criação e remoção de dev continuam só pelo painel do Supabase.
revoke insert, update, delete on public.dev_users from anon, authenticated;
grant select on public.dev_users to authenticated;
grant update (name) on public.dev_users to authenticated;

create or replace function public.protect_dev_user_email()
returns trigger
language plpgsql
as $$
begin
  if new.email is distinct from old.email then
    raise exception 'O e-mail de login do dev não pode ser alterado por aqui.';
  end if;
  return new;
end;
$$;

drop trigger if exists dev_users_protect_email on public.dev_users;
create trigger dev_users_protect_email
before update on public.dev_users
for each row execute function public.protect_dev_user_email();

-- ---------- PUBLICADOR AUTOMÁTICO E TRAVADO ----------
create or replace function public.set_game_publisher()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  logged_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  logged_name text;
begin
  select name into logged_name
  from public.dev_users
  where lower(email) = logged_email;

  if tg_op = 'INSERT' then
    if logged_email <> '' then
      -- Quem está logado é quem publicou, sem exceção pelo site.
      new.publisher_email := logged_email;
      new.publisher_name := coalesce(logged_name, new.publisher_name, new.owner, 'DevLudix');
      new.updated_by_email := logged_email;
      new.updated_by_name := coalesce(logged_name, '');
    else
      -- Inserção manual pelo SQL Editor mantém o nome informado.
      new.publisher_name := coalesce(nullif(new.publisher_name, ''), nullif(new.owner, ''), 'DevLudix');
    end if;
    new.owner := new.publisher_name;
    return new;
  end if;

  -- UPDATE pelo site: publicador original não muda.
  if logged_email <> '' then
    if new.publisher_email is distinct from old.publisher_email
       or new.publisher_name is distinct from old.publisher_name then
      raise exception 'O dev que publicou o projeto não pode ser alterado.';
    end if;
    new.updated_by_email := logged_email;
    new.updated_by_name := coalesce(logged_name, '');
  end if;

  new.owner := new.publisher_name;
  return new;
end;
$$;

drop trigger if exists games_set_publisher on public.games;
create trigger games_set_publisher
before insert or update on public.games
for each row execute function public.set_game_publisher();
