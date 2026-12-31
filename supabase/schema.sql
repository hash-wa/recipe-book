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
  image_url   text,
  ingredients text[] not null default '{}',
  steps       text[] not null default '{}',
  tags        text[] not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  deleted_at  timestamptz            -- soft delete: set = in the trash
);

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
  with check (owner_id = auth.uid());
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
