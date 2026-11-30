-- lowkey 0011: games for matched pairs
--
-- "This or That": both pick sides on the same 5 prompts; neither sees the
-- other's picks until both have answered.
-- "Two Truths and a Lie": each writes three statements and marks the lie; once
-- both have written, each guesses the other's lie, and only then sees it.
--
-- Only the two people in a live, unblocked match can see or play a game
-- (public.in_live_match, the same rule as chat). Answers live in
-- private.game_moves, which the Data API can't reach; game_state() reveals
-- them only when the rules above allow. Games disappear with the chat: hidden
-- after 24 hours or as soon as the match ends (block, unmatch, report), and
-- deleted by the sweep.

create table public.games (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  kind text not null check (kind in ('this_or_that', 'two_truths')),
  -- This or That: [["Chai","Coffee"], ...]. Two Truths: [].
  prompts jsonb not null default '[]'::jsonb,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);
create index games_match_idx on public.games (match_id, created_at desc);
alter table public.games enable row level security;

grant select on public.games to authenticated;
create policy games_read_live on public.games for select to authenticated
  using (expires_at > now() and (select public.in_live_match(match_id)));

create table private.game_moves (
  game_id uuid not null references public.games(id) on delete cascade,
  player uuid not null references auth.users(id) on delete cascade,
  answers smallint[],   -- This or That: 0 or 1 per prompt
  statements text[],    -- Two Truths: exactly three
  lie smallint,         -- Two Truths: which statement is the lie (0-2)
  guess smallint,       -- Two Truths: my guess at the other person's lie
  updated_at timestamptz not null default now(),
  primary key (game_id, player)
);

-- The game, if the caller may play it right now; else null.
create function private.playable_game(p_game uuid)
returns public.games language sql stable security definer set search_path = '' as $$
  select g.* from public.games g
  where g.id = p_game and g.expires_at > now() and public.in_live_match(g.match_id)
$$;

-- ---------------------------------------------------------------------------
-- Start (or return the running) game of a kind in a match.
-- Returns jsonb {result, game_id?}. result: ok, bad_kind, no_match, rate_limited
-- ---------------------------------------------------------------------------
create function public.start_game(p_match uuid, p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_kind not in ('this_or_that', 'two_truths') then return jsonb_build_object('result', 'bad_kind'); end if;
  if p_match is null or not public.in_live_match(p_match) or not private.is_member(v_uid) then
    return jsonb_build_object('result', 'no_match');
  end if;

  perform pg_advisory_xact_lock(hashtext('game:' || p_match::text || p_kind));
  select id into v_id from public.games
   where match_id = p_match and kind = p_kind and expires_at > now()
   order by created_at desc limit 1;
  if found then return jsonb_build_object('result', 'ok', 'game_id', v_id); end if;

  if not private.user_rate_limit('game', 30, 86400) then return jsonb_build_object('result', 'rate_limited'); end if;
  insert into public.games (match_id, kind, created_by, prompts)
  values (p_match, p_kind, v_uid, case when p_kind = 'this_or_that' then (
    select jsonb_agg(p) from (
      select p from jsonb_array_elements('[
        ["Chai","Coffee"],["Mountains","Beaches"],["Early bird","Night owl"],["Biryani","Pizza"],
        ["Texting","Calling"],["Movie at home","Movie at the theatre"],["Plan everything","Go with the flow"],
        ["Dogs","Cats"],["Front bench","Back bench"],["Sunrise","Sunset"],["Street food","Cafe"],
        ["Road trip","Flight"],["Books","Podcasts"],["Dance","Watch others dance"],["Sweet","Spicy"],
        ["Rain","Winter"],["Group plans","One-on-one"],["Canteen","Home food"],["Memes","Voice notes"],
        ["Old songs","New releases"]
      ]'::jsonb) p order by random() limit 5) s)
    else '[]'::jsonb end)
  returning id into v_id;
  return jsonb_build_object('result', 'ok', 'game_id', v_id);
end $$;
revoke execute on function public.start_game(uuid, text) from public, anon;
grant execute on function public.start_game(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Moves. Each returns ok, gone, bad_input, already or not_ready (no raise for
-- player mistakes). An answer can't be changed once given.
-- ---------------------------------------------------------------------------
create function public.play_this_or_that(p_game uuid, p_answers smallint[])
returns text language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.playable_game(p_game);
begin
  if g.id is null or g.kind <> 'this_or_that' then return 'gone'; end if;
  if p_answers is null or cardinality(p_answers) <> jsonb_array_length(g.prompts)
     or exists (select 1 from unnest(p_answers) a where a is null or a not in (0, 1)) then
    return 'bad_input';
  end if;
  insert into private.game_moves (game_id, player, answers) values (g.id, auth.uid(), p_answers)
  on conflict (game_id, player) do nothing;
  return case when found then 'ok' else 'already' end;
end $$;

create function public.play_two_truths(p_game uuid, p_statements text[], p_lie smallint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.playable_game(p_game);
  v text[];
begin
  if g.id is null or g.kind <> 'two_truths' then return 'gone'; end if;
  select array_agg(trim(private.clean_text(s)) order by i) into v from unnest(p_statements) with ordinality x(s, i);
  if cardinality(v) is distinct from 3 or p_lie is null or p_lie not between 0 and 2
     or exists (select 1 from unnest(v) s where char_length(s) not between 1 and 120) then
    return 'bad_input';
  end if;
  insert into private.game_moves (game_id, player, statements, lie) values (g.id, auth.uid(), v, p_lie)
  on conflict (game_id, player) do nothing;
  return case when found then 'ok' else 'already' end;
end $$;

-- Guess which of the other person's statements is the lie (after both wrote).
create function public.guess_lie(p_game uuid, p_guess smallint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  g public.games := private.playable_game(p_game);
begin
  if g.id is null or g.kind <> 'two_truths' then return 'gone'; end if;
  if p_guess is null or p_guess not between 0 and 2 then return 'bad_input'; end if;
  if (select count(*) from private.game_moves where game_id = g.id and statements is not null) < 2 then
    return 'not_ready';
  end if;
  update private.game_moves set guess = p_guess, updated_at = now()
   where game_id = g.id and player = auth.uid() and guess is null;
  return case when found then 'ok' else 'already' end;
end $$;

-- ---------------------------------------------------------------------------
-- What the caller may see of a game, or null. "them" never contains anything
-- the rules haven't revealed yet.
-- ---------------------------------------------------------------------------
create function public.game_state(p_game uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  g public.games := private.playable_game(p_game);
  me private.game_moves;
  them private.game_moves;
begin
  if g.id is null then return null; end if;
  select * into me from private.game_moves where game_id = g.id and player = auth.uid();
  select * into them from private.game_moves where game_id = g.id and player <> auth.uid();
  return jsonb_build_object(
    'id', g.id, 'match_id', g.match_id, 'kind', g.kind, 'prompts', g.prompts, 'expires_at', g.expires_at,
    'mine', jsonb_build_object('answers', me.answers, 'statements', me.statements, 'lie', me.lie, 'guess', me.guess),
    'theirs', case g.kind
      when 'this_or_that' then jsonb_build_object(
        'done', them.answers is not null,
        'answers', case when me.answers is not null then them.answers end)
      else jsonb_build_object(
        'wrote', them.statements is not null,
        'statements', case when me.statements is not null then them.statements end,
        'lie', case when me.guess is not null then them.lie end,
        'guess', case when them.guess is not null then them.guess end)
    end);
end $$;

revoke execute on function public.play_this_or_that(uuid, smallint[]) from public, anon;
revoke execute on function public.play_two_truths(uuid, text[], smallint) from public, anon;
revoke execute on function public.guess_lie(uuid, smallint) from public, anon;
revoke execute on function public.game_state(uuid) from public, anon;
grant execute on function public.play_this_or_that(uuid, smallint[]) to authenticated;
grant execute on function public.play_two_truths(uuid, text[], smallint) to authenticated;
grant execute on function public.guess_lie(uuid, smallint) to authenticated;
grant execute on function public.game_state(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The sweep (as in 0006) now also deletes games older than 24 hours and games
-- in matches that ended. Their moves go with them (cascade).
-- ---------------------------------------------------------------------------
create or replace function public.sweep_expired()
returns table (bucket text, path text)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.expire_overdue_matches();

  delete from public.messages msg
  using public.matches m
  where m.id = msg.match_id
    and (msg.expires_at <= now() or m.status <> 'active');

  delete from public.games g
  using public.matches m
  where m.id = g.match_id
    and (g.expires_at <= now() or m.status <> 'active');

  update public.calls set status = 'missed', ended_at = now()
   where status = 'ringing' and started_at <= now() - interval '45 seconds';
  update public.calls set status = 'ended', ended_at = now()
   where status = 'active' and answered_at <= now() - interval '6 hours';
  delete from public.calls where started_at <= now() - interval '30 days';

  insert into private.media_deletions (bucket, path)
    select 'evidence', unnest(e.files) from private.report_evidence e
    join private.reports r on r.id = e.report_id where r.retain_until <= now()
  on conflict do nothing;
  delete from private.reports where retain_until <= now();
  delete from private.grievances where retain_until <= now();
  delete from private.feedback where created_at <= now() - interval '365 days';
  delete from private.rate_limits where window_start <= now() - interval '2 days';

  return query
  select d.bucket, d.path from private.media_deletions d
  where d.not_before <= now()
  order by d.queued_at
  limit 500;
end $$;
revoke execute on function public.sweep_expired() from public, anon, authenticated;
grant execute on function public.sweep_expired() to service_role;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
