-- 48_flashcard_progress.sql
--
-- NOT APPLIED YET (written 4 Dec 2026). Run it in the Supabase SQL editor when account
-- progress for flashcards is approved. Until then /flashcards keeps progress in the
-- browser only and says so; nothing breaks.
--
-- Card content is NOT stored here: it ships as a static file (src/data/flashcards/<code>.json).
-- These tables hold only each student's review state, so they stay small:
--   1. flashcard_progress  one row per user per card (spaced-repetition state + scores)
--   2. flashcard_daily     one row per user per subject per day (reviews, points)
--   3. flashcard_log_review()  adds one review to today's row (atomic increment)
--
-- Additive only: no existing row or column is changed. Undo steps are at the end.

begin;

-- 1. Review state per card -----------------------------------------------------
create table if not exists public.flashcard_progress (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Subject code of the deck, e.g. '4PH1'.
  subject_code text not null check (char_length(subject_code) between 2 and 12),
  -- Card id from the deck file, e.g. '4PH1-2.13-01'.
  card_id      text not null check (char_length(card_id) between 3 and 80),
  due_at       timestamptz not null,
  last_score   real not null check (last_score in (0, 0.5, 1)),
  best_score   real not null check (best_score in (0, 0.5, 1)),
  reps         integer not null default 0 check (reps >= 0),
  lapses       integer not null default 0 check (lapses >= 0),
  -- The rest of the FSRS card (stability, difficulty, state, steps, dates).
  fsrs         jsonb not null check (pg_column_size(fsrs) < 2048),
  updated_at   timestamptz not null default now(),
  primary key (user_id, card_id)
);

create index if not exists flashcard_progress_due_idx
  on public.flashcard_progress (user_id, subject_code, due_at);

alter table public.flashcard_progress enable row level security;

create policy flashcard_progress_select_own on public.flashcard_progress
  for select using (auth.uid() = user_id);
create policy flashcard_progress_insert_own on public.flashcard_progress
  for insert with check (auth.uid() = user_id);
create policy flashcard_progress_update_own on public.flashcard_progress
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy flashcard_progress_delete_own on public.flashcard_progress
  for delete using (auth.uid() = user_id);

-- 2. Daily totals --------------------------------------------------------------
create table if not exists public.flashcard_daily (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject_code text not null check (char_length(subject_code) between 2 and 12),
  day          date not null,
  reviews      integer not null default 0 check (reviews between 0 and 5000),
  points       real not null default 0 check (points >= 0 and points <= reviews),
  primary key (user_id, subject_code, day)
);

alter table public.flashcard_daily enable row level security;

create policy flashcard_daily_select_own on public.flashcard_daily
  for select using (auth.uid() = user_id);
create policy flashcard_daily_insert_own on public.flashcard_daily
  for insert with check (auth.uid() = user_id);
create policy flashcard_daily_update_own on public.flashcard_daily
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. Count one review atomically. Each device adds its own reviews, so two devices (or two
--    quick ratings) never overwrite each other's totals the way an upsert of local totals would.
create or replace function public.flashcard_log_review(p_subject_code text, p_day date, p_points real)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.flashcard_daily (user_id, subject_code, day, reviews, points)
  values (auth.uid(), p_subject_code, p_day, 1, p_points)
  on conflict (user_id, subject_code, day) do update
    set reviews = flashcard_daily.reviews + 1,
        points  = flashcard_daily.points + excluded.points;
$$;

revoke all on function public.flashcard_log_review(text, date, real) from public, anon;
grant execute on function public.flashcard_log_review(text, date, real) to authenticated;

grant select, insert, update, delete on public.flashcard_progress to authenticated;
grant select, insert, update on public.flashcard_daily to authenticated;

commit;

-- Undo:
--   drop function if exists public.flashcard_log_review(text, date, real);
--   drop table if exists public.flashcard_daily;
--   drop table if exists public.flashcard_progress;
