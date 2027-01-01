-- ─────────────────────────────────────────────────────────────────────────────
-- Recipe Book — Supabase schema
-- Run once in the Supabase dashboard: SQL Editor → New query → paste → Run.
--
-- Model: a user owns a "book". The owner invites people by Google email as
-- viewers (read only) or editors (add / edit / delete recipes).
-- All access is enforced in the database by row-level security (RLS), so the
-- public anon key in index.html cannot be used to read anything without
-- signing in with an invited account.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── TABLES ──────────────────────────────────────────────────────────────────
create table if not exists public.books (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null default 'My Recipe Book',
  created_at timestamptz not null default now()
);

create table if not exists public.book_members (
  book_id  uuid not null references public.books(id) on delete cascade,
  email    text not null check (email = lower(email)),
  role     text not null default 'viewer' check (role in ('viewer', 'editor')),
  added_at timestamptz not null default now(),
  primary key (book_id, email)
);

create table if not exists public.recipes (
  id          uuid primary key default gen_random_uuid(),
  book_id     uuid not null references public.books(id) on delete cascade,
  title       text not null check (length(trim(title)) > 0),
  source_url  text,
  image_url   text,                  -- external image link
  image_path  text,                  -- uploaded photo in the recipe-photos bucket
  ingredients text[] not null default '{}',
  steps       text[] not null default '{}',
  tags        text[] not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  deleted_at  timestamptz            -- soft delete: set = in the trash
);

-- Added after the first release; safe to re-run on an existing database.
alter table public.recipes add column if not exists image_path text;
-- Reviewed cooking plan: which ingredients (and how much) go into each step, plus
-- optional step titles. Written by the app's Cooking plan screen; null = not reviewed.
alter table public.recipes add column if not exists cook_plan jsonb;

create index if not exists recipes_book_live_idx on public.recipes (book_id) where deleted_at is null;
create index if not exists recipes_tags_idx      on public.recipes using gin (tags);

-- ── updated_at TRIGGER ──────────────────────────────────────────────────────
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists recipes_touch on public.recipes;
create trigger recipes_touch before update on public.recipes
  for each row execute function public.touch_updated_at();

-- ── ROLE HELPER ─────────────────────────────────────────────────────────────
-- Returns 'owner', 'editor', 'viewer' or null for the signed-in user.
-- SECURITY DEFINER so policies can call it without recursing into RLS.
create or replace function public.book_role(b uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from books where id = b and owner_id = auth.uid()) then 'owner'
    else (select role from book_members
          where book_id = b and email = lower(auth.jwt() ->> 'email'))
  end
$$;
revoke all on function public.book_role(uuid) from public;
grant execute on function public.book_role(uuid) to authenticated;

-- Only one book: the first person to sign in creates it, and everyone else
-- joins by invitation. This stops strangers from making books of their own
-- (and from using AI import, which the owner pays for).
create or replace function public.can_create_book() returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from books)
$$;
revoke all on function public.can_create_book() from public;
grant execute on function public.can_create_book() to authenticated;

-- ── TABLE ACCESS ────────────────────────────────────────────────────────────
-- Some projects don't expose new tables to the API automatically. Signed-in
-- users get table access here; the policies below decide which rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.books, public.book_members, public.recipes to authenticated;
revoke all on public.books, public.book_members, public.recipes from anon;

-- ── ROW-LEVEL SECURITY ──────────────────────────────────────────────────────
alter table public.books        enable row level security;
alter table public.book_members enable row level security;
alter table public.recipes      enable row level security;

-- books
drop policy if exists "books: read"   on public.books;
drop policy if exists "books: create" on public.books;
drop policy if exists "books: update" on public.books;
drop policy if exists "books: delete" on public.books;
create policy "books: read"   on public.books for select to authenticated
  using (owner_id = auth.uid() or public.book_role(id) is not null);
create policy "books: create" on public.books for insert to authenticated
  with check (owner_id = auth.uid() and public.can_create_book());
create policy "books: update" on public.books for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "books: delete" on public.books for delete to authenticated
  using (owner_id = auth.uid());

-- book_members: the owner manages the list; members can see their own entry
drop policy if exists "members: owner manages" on public.book_members;
drop policy if exists "members: see self"      on public.book_members;
create policy "members: owner manages" on public.book_members for all to authenticated
  using (public.book_role(book_id) = 'owner')
  with check (public.book_role(book_id) = 'owner');
create policy "members: see self" on public.book_members for select to authenticated
  using (email = lower(auth.jwt() ->> 'email'));

-- recipes
drop policy if exists "recipes: read"   on public.recipes;
drop policy if exists "recipes: insert" on public.recipes;
drop policy if exists "recipes: update" on public.recipes;
drop policy if exists "recipes: delete" on public.recipes;
create policy "recipes: read" on public.recipes for select to authenticated
  using (public.book_role(book_id) is not null);
create policy "recipes: insert" on public.recipes for insert to authenticated
  with check (public.book_role(book_id) in ('owner', 'editor'));
create policy "recipes: update" on public.recipes for update to authenticated
  using      (public.book_role(book_id) in ('owner', 'editor'))
  with check (public.book_role(book_id) in ('owner', 'editor'));
-- Permanent delete is owner-only; the app itself only soft-deletes.
create policy "recipes: delete" on public.recipes for delete to authenticated
  using (public.book_role(book_id) = 'owner');

-- ── RECIPE PHOTOS (Supabase Storage) ────────────────────────────────────────
-- Private bucket: photos are only readable by people with access to the book,
-- through short-lived signed links. Files live at <book_id>/<random>.jpg.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-photos', 'recipe-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Folder name → book id, or null if it isn't a uuid.
create or replace function public.try_uuid(t text) returns uuid
language plpgsql immutable as $$
begin
  return t::uuid;
exception when others then
  return null;
end $$;
grant execute on function public.try_uuid(text) to authenticated;

drop policy if exists "photos: read"   on storage.objects;
drop policy if exists "photos: upload" on storage.objects;
drop policy if exists "photos: delete" on storage.objects;
create policy "photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'recipe-photos'
         and public.book_role(public.try_uuid((storage.foldername(name))[1])) is not null);
create policy "photos: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'recipe-photos'
              and public.book_role(public.try_uuid((storage.foldername(name))[1])) in ('owner', 'editor'));
create policy "photos: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'recipe-photos'
         and public.book_role(public.try_uuid((storage.foldername(name))[1])) in ('owner', 'editor'));

-- ── COOKING LOGS ────────────────────────────────────────────────────────────
-- One row each time someone finishes a recipe in cooking mode: how long each
-- step actually took next to the app's estimate. Each person sees only their own.
create table if not exists public.cook_logs (
  id                uuid primary key default gen_random_uuid(),
  recipe_id         uuid not null references public.recipes(id) on delete cascade,
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  started_at        timestamptz not null,
  finished_at       timestamptz not null default now(),
  total_seconds     integer not null check (total_seconds >= 0),
  gather_seconds    integer not null default 0 check (gather_seconds >= 0),
  estimated_seconds integer,
  -- [{ i, text, kind, estimated, est_active_seconds, est_passive_seconds, seconds }]
  steps             jsonb not null default '[]'
);
create index if not exists cook_logs_recipe_idx on public.cook_logs (recipe_id, user_id, finished_at desc);

grant select, insert, delete on public.cook_logs to authenticated;
revoke all on public.cook_logs from anon;
alter table public.cook_logs enable row level security;

drop policy if exists "cook_logs: read own"   on public.cook_logs;
drop policy if exists "cook_logs: insert own" on public.cook_logs;
drop policy if exists "cook_logs: delete own" on public.cook_logs;
create policy "cook_logs: read own" on public.cook_logs for select to authenticated
  using (user_id = auth.uid());
create policy "cook_logs: insert own" on public.cook_logs for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.recipes r
                          where r.id = recipe_id and public.book_role(r.book_id) is not null));
create policy "cook_logs: delete own" on public.cook_logs for delete to authenticated
  using (user_id = auth.uid());

-- ── STRUCTURED RECIPES (new app, app/) ───────────────────────────────────────
-- The new app keeps each recipe as steps that own their ingredients (see
-- supabase/functions/_shared/recipe-schema.ts). When it saves, it also writes
-- the plain ingredients/steps columns, so the old app keeps working.
alter table public.recipes add column if not exists structured jsonb;
-- Fingerprint of the title/ingredients/steps text the structured version matches.
-- A mismatch means the recipe was edited in the old app since; the new app offers to redo it.
alter table public.recipes add column if not exists structured_src text;
-- All of a recipe's links (the write-up, a video…). source_url mirrors the first one for the old app.
alter table public.recipes add column if not exists source_links text[];
-- Favourites (the heart). Recipes tagged "*" become favourites and lose that tag.
alter table public.recipes add column if not exists favorite boolean not null default false;
-- The cook's own notes for next time ("needed 5 more minutes"), kept apart from the recipe's notes.
alter table public.recipes add column if not exists cook_notes text;
update public.recipes set favorite = true
  where not favorite and exists (select 1 from unnest(tags) t where btrim(t) = '*');
-- Tags are lowercase, so "Dinner" and "dinner" are one tag. Keeps their order; drops "*" and blanks.
update public.recipes r set tags = c.clean
  from (select id, coalesce(array(
          select t from (select lower(btrim(x)) t, min(o) o from unnest(tags) with ordinality u(x, o)
                         where btrim(x) not in ('', '*') group by 1) q order by o), '{}') clean
        from public.recipes) c
  where c.id = r.id and r.tags is distinct from c.clean;

-- One row per AI conversion, for the daily per-person limit in the
-- structure-recipe Edge Function. People see and add only their own.
create table if not exists public.ai_imports (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('url', 'text', 'photo', 'convert')),
  created_at timestamptz not null default now()
);
create index if not exists ai_imports_user_idx on public.ai_imports (user_id, created_at desc);
grant select, insert on public.ai_imports to authenticated;
grant usage on sequence public.ai_imports_id_seq to authenticated;
revoke all on public.ai_imports from anon;
alter table public.ai_imports enable row level security;
drop policy if exists "ai_imports: read own"   on public.ai_imports;
drop policy if exists "ai_imports: insert own" on public.ai_imports;
create policy "ai_imports: read own" on public.ai_imports for select to authenticated using (user_id = auth.uid());
create policy "ai_imports: insert own" on public.ai_imports for insert to authenticated with check (user_id = auth.uid());
