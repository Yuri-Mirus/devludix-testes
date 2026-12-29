-- ============================================================
-- DEVLUDIX - CONFIGURAÇÃO COMPLETA DO SUPABASE
-- Como usar:
-- 1. Abra seu projeto no Supabase
-- 2. Vá em SQL Editor > New query
-- 3. Cole este arquivo inteiro e clique em Run
-- 4. Depois crie os 2 usuários dev em Authentication > Users
-- 5. No final deste arquivo, troque os e-mails de exemplo
--    pelos e-mails reais dos 2 devs e rode só aquele trecho,
--    ou já troque antes de rodar tudo.
-- Pode rodar mais de uma vez sem duplicar as tabelas.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- DEVS AUTORIZADOS ----------
create table if not exists public.dev_users (
  email text primary key,
  name text not null default 'Dev',
  created_at timestamptz not null default now()
);

-- ---------- JOGOS ----------
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  genre text not null default 'Outro',
  status text not null default 'Em teste',
  version text not null default '',
  platform text not null default '',
  owner text not null default '',
  publisher_email text not null default '',
  publisher_name text not null default '',
  updated_by_email text not null default '',
  updated_by_name text not null default '',
  short_description text not null default '',
  long_description text not null default '',
  banner_url text not null default '',
  play_url text not null default '',
  download_url text not null default '',
  trailer_url text not null default '',
  deadline date,
  focus text not null default '',
  controls text not null default '',
  requirements text not null default '',
  known_bugs text not null default '',
  changelog text not null default '',
  featured boolean not null default false,
  accepting boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- FEEDBACKS E BUGS ----------
create table if not exists public.feedbacks (
  id uuid primary key default gen_random_uuid(),
  game_id uuid references public.games(id) on delete set null,
  tester text not null,
  contact text not null default '',
  version text not null default '',
  device text not null default '',
  browser text not null default '',
  time_played text not null default '',
  recommend text not null default '',
  ratings jsonb not null default '{}'::jsonb,
  difficulty text not null default '',
  performance_text text not null default '',
  comment text not null default '',
  best text not null default '',
  worst text not null default '',
  suggestions text not null default '',
  bug jsonb,
  status text not null default 'Novo',
  dev_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- CONFIGURAÇÕES DO SITE ----------
create table if not exists public.site_settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);

create index if not exists games_created_at_idx on public.games(created_at desc);
create index if not exists feedbacks_game_id_idx on public.feedbacks(game_id);
create index if not exists feedbacks_created_at_idx on public.feedbacks(created_at desc);
create index if not exists feedbacks_status_idx on public.feedbacks(status);

-- ---------- ATUALIZAR updated_at AUTOMATICAMENTE ----------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists games_set_updated_at on public.games;
create trigger games_set_updated_at
before update on public.games
for each row execute function public.set_updated_at();

drop trigger if exists feedbacks_set_updated_at on public.feedbacks;
create trigger feedbacks_set_updated_at
before update on public.feedbacks
for each row execute function public.set_updated_at();

-- ---------- QUEM É DEV? ----------
-- Retorna true somente se o e-mail logado estiver em dev_users.
create or replace function public.is_dev()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.dev_users
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ---------- SEGURANÇA (RLS) ----------
alter table public.dev_users enable row level security;
alter table public.games enable row level security;
alter table public.feedbacks enable row level security;
alter table public.site_settings enable row level security;

-- dev_users: só dev enxerga a lista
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

-- games: todo mundo lê, só dev cria/edita/apaga
drop policy if exists "publico le jogos" on public.games;
create policy "publico le jogos"
on public.games for select
to anon, authenticated
using (true);

drop policy if exists "devs criam jogos" on public.games;
create policy "devs criam jogos"
on public.games for insert
to authenticated
with check (public.is_dev());

drop policy if exists "devs editam jogos" on public.games;
create policy "devs editam jogos"
on public.games for update
to authenticated
using (public.is_dev())
with check (public.is_dev());

drop policy if exists "devs apagam jogos" on public.games;
create policy "devs apagam jogos"
on public.games for delete
to authenticated
using (public.is_dev());

-- feedbacks: testador envia, só dev lê/edita/apaga
-- Assim o contato do testador não fica público.
drop policy if exists "publico envia feedback" on public.feedbacks;
create policy "publico envia feedback"
on public.feedbacks for insert
to anon, authenticated
with check (status = 'Novo' and dev_note = '');

drop policy if exists "devs leem feedbacks" on public.feedbacks;
create policy "devs leem feedbacks"
on public.feedbacks for select
to authenticated
using (public.is_dev());

drop policy if exists "devs editam feedbacks" on public.feedbacks;
create policy "devs editam feedbacks"
on public.feedbacks for update
to authenticated
using (public.is_dev())
with check (public.is_dev());

drop policy if exists "devs apagam feedbacks" on public.feedbacks;
create policy "devs apagam feedbacks"
on public.feedbacks for delete
to authenticated
using (public.is_dev());

-- site_settings: todo mundo lê, só dev altera
drop policy if exists "publico le configuracoes" on public.site_settings;
create policy "publico le configuracoes"
on public.site_settings for select
to anon, authenticated
using (true);

drop policy if exists "devs criam configuracoes" on public.site_settings;
create policy "devs criam configuracoes"
on public.site_settings for insert
to authenticated
with check (public.is_dev());

drop policy if exists "devs editam configuracoes" on public.site_settings;
create policy "devs editam configuracoes"
on public.site_settings for update
to authenticated
using (public.is_dev())
with check (public.is_dev());

-- ---------- STORAGE: BANNERS DOS JOGOS ----------
insert into storage.buckets (id, name, public)
values ('banners', 'banners', true)
on conflict (id) do update set public = true;

drop policy if exists "publico ve banners" on storage.objects;
create policy "publico ve banners"
on storage.objects for select
to anon, authenticated
using (bucket_id = 'banners');

drop policy if exists "devs enviam banners" on storage.objects;
create policy "devs enviam banners"
on storage.objects for insert
to authenticated
with check (bucket_id = 'banners' and public.is_dev());

drop policy if exists "devs editam banners" on storage.objects;
create policy "devs editam banners"
on storage.objects for update
to authenticated
using (bucket_id = 'banners' and public.is_dev())
with check (bucket_id = 'banners' and public.is_dev());

drop policy if exists "devs apagam banners" on storage.objects;
create policy "devs apagam banners"
on storage.objects for delete
to authenticated
using (bucket_id = 'banners' and public.is_dev());

-- ---------- JOGO DE EXEMPLO ----------
insert into public.games (
  name, genre, status, version, platform, owner, publisher_name,
  short_description, long_description, banner_url,
  focus, controls, changelog, featured, accepting
)
select
  'Neon Runner (exemplo)', 'Plataforma', 'Beta', '0.1.0',
  'Navegador, PC e celular', 'DevLudix', 'DevLudix',
  'Jogo de exemplo vindo do Supabase. Edite ou apague na Área Dev e coloque o jogo de vocês.',
  'Se você está vendo este jogo, o site já está lendo do banco de dados do Supabase. Entre na Área Dev para editar, apagar ou adicionar os jogos reais.',
  'assets/arte-principal-horizontal.jpg',
  'Testem o formulário de feedback e vejam como ele chega no painel dos devs.',
  'Exemplo: setas movem, espaço pula.',
  'Versão inicial de exemplo.',
  true, true
where not exists (
  select 1 from public.games where name = 'Neon Runner (exemplo)'
);

insert into public.site_settings (key, value)
values ('repo_url', ''), ('community_url', '')
on conflict (key) do nothing;

-- ============================================================
-- ÚLTIMO PASSO: AUTORIZAR OS 2 DEVS
-- Troque os nomes e e-mails abaixo pelos reais.
-- Os e-mails precisam ser os mesmos criados em
-- Authentication > Users no Supabase.
-- Depois rode este trecho.
-- ============================================================
insert into public.dev_users (email, name)
values
  ('dev1@exemplo.com', 'Dev 1'),
  ('dev2@exemplo.com', 'Dev 2')
on conflict (email) do update set name = excluded.name;


-- ---------- ESTATÍSTICAS PÚBLICAS ----------
-- Mostra nota média e quantidade sem expor os feedbacks,
-- porque contato do testador é informação privada dos devs.
create or replace function public.get_game_stats()
returns table (game_id uuid, feedback_count bigint, avg_rating numeric)
language sql
stable
security definer
set search_path = public
as $$
  select game_id, count(*) as feedback_count,
         avg(nullif(ratings ->> 'geral', '')::numeric) as avg_rating
  from public.feedbacks
  where game_id is not null
  group by game_id;
$$;

create or replace function public.get_public_stats()
returns table (total_feedbacks bigint, avg_rating numeric, open_bugs bigint)
language sql
stable
security definer
set search_path = public
as $$
  select
    count(*) as total_feedbacks,
    avg(nullif(ratings ->> 'geral', '')::numeric) as avg_rating,
    count(*) filter (
      where bug is not null and status not in ('Corrigido', 'Ignorado')
    ) as open_bugs
  from public.feedbacks;
$$;

grant execute on function public.get_game_stats() to anon, authenticated;
grant execute on function public.get_public_stats() to anon, authenticated;
grant execute on function public.is_dev() to anon, authenticated;


-- ---------- PERMISSÕES DE ACESSO ÀS TABELAS ----------
-- As políticas RLS acima decidem linha por linha.
-- Estes grants liberam o acesso básico das roles do site.
grant select on public.games to anon, authenticated;
grant insert, update, delete on public.games to authenticated;
grant insert on public.feedbacks to anon, authenticated;
grant select, update, delete on public.feedbacks to authenticated;
grant select on public.site_settings to anon, authenticated;
grant insert, update on public.site_settings to authenticated;
revoke insert, update, delete on public.dev_users from anon, authenticated;
grant select on public.dev_users to authenticated;
grant update (name) on public.dev_users to authenticated;

-- ---------- TEMPO REAL ----------
-- Faz o site atualizar sozinho quando jogo ou feedback muda.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'games'
  ) then
    alter publication supabase_realtime add table public.games;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'feedbacks'
  ) then
    alter publication supabase_realtime add table public.feedbacks;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'site_settings'
  ) then
    alter publication supabase_realtime add table public.site_settings;
  end if;
end $$;


-- ---------- CONTA PRÓPRIA E PUBLICADOR TRAVADO ----------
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
