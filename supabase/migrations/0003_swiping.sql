-- lowkey 0003: swipe deck, likes and passes, mutual matches, first-move rule
--
-- Who can see whom is decided in one place, private.can_see(viewer, target),
-- and every function that shows or acts on another person goes through it.
-- Nobody can read the swipes table, so "who liked me" is never exposed.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table public.swipes (
  swiper uuid not null references auth.users(id) on delete cascade,
  target uuid not null references auth.users(id) on delete cascade,
  liked boolean not null,
  created_at timestamptz not null default now(),
  primary key (swiper, target),
  check (swiper <> target)
);
create index swipes_target_liked_idx on public.swipes (target, swiper) where liked;
alter table public.swipes enable row level security;
-- No grants and no policies: only the functions below touch swipes.

-- Blocks are created in phase 6 (block and report). The table exists now so the
-- deck and matches already respect it.
create table public.blocks (
  blocker uuid not null references auth.users(id) on delete cascade,
  blocked uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index blocks_blocked_idx on public.blocks (blocked, blocker);
alter table public.blocks enable row level security;

create type public.first_mover as enum ('a', 'b', 'either');
create type public.match_status as enum ('active', 'expired', 'unmatched');

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  first_mover public.first_mover not null,
  -- Set only for woman–man matches: the woman must message before this time.
  opener_deadline timestamptz,
  opened_at timestamptz,
  status public.match_status not null default 'active',
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (user_a, user_b),
  check (user_a < user_b),
  check ((first_mover = 'either') = (opener_deadline is null))
);
create index matches_user_b_idx on public.matches (user_b);
alter table public.matches enable row level security;

-- Each person can read only their own matches' rows.
grant select on public.matches to authenticated;
create policy matches_read_own on public.matches for select to authenticated
  using (auth.uid() in (user_a, user_b));

-- ---------------------------------------------------------------------------
-- 2. Visibility
-- ---------------------------------------------------------------------------
-- A member who may use the app: active account and a complete profile.
create function private.is_member(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.accounts a where a.user_id = p_uid and a.status = 'active')
     and private.profile_complete(p_uid)
$$;

create function private.is_blocked_either_way(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks
    where (blocker = p_a and blocked = p_b) or (blocker = p_b and blocked = p_a)
  )
$$;

-- Can `viewer` be shown `target` in the deck? Both must be members, neither
-- paused, neither has blocked the other, each fits the other's "show me", and
-- if either hides their own college, people from the same college are hidden
-- both ways.
create function private.can_see(p_viewer uuid, p_target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_viewer <> p_target
     and private.is_member(p_viewer)
     and private.is_member(p_target)
     and not private.is_blocked_either_way(p_viewer, p_target)
     and exists (
       select 1 from public.profiles v, public.profiles t
       where v.user_id = p_viewer and t.user_id = p_target
         and not v.paused and not t.paused
         and t.gender = any (v.show_me)
         and v.gender = any (t.show_me)
         and not ((v.hide_own_college or t.hide_own_college) and v.college_id = t.college_id)
     )
$$;

-- Who moves first: in a woman–man match the woman does, within 24 hours.
-- Everyone else: either person. Returns ('a'|'b'|'either').
create function private.first_mover_for(p_a uuid, p_b uuid)
returns public.first_mover language sql stable security definer set search_path = '' as $$
  select case
    when ga.gender = 'woman' and gb.gender = 'man' then 'a'::public.first_mover
    when ga.gender = 'man' and gb.gender = 'woman' then 'b'::public.first_mover
    else 'either'::public.first_mover
  end
  from public.profiles ga, public.profiles gb
  where ga.user_id = p_a and gb.user_id = p_b
$$;

-- A match counts as live while active and, if it has a first-move deadline,
-- the first message was sent or the deadline hasn't passed. The scheduled
-- sweep (phase 4) also marks overdue matches 'expired'; this check means the
-- rule holds even before the sweep runs.
create function private.match_is_live(m public.matches)
returns boolean language sql stable set search_path = '' as $$
  select m.status = 'active'
     and (m.opener_deadline is null or m.opened_at is not null or m.opener_deadline > now())
$$;

-- ---------------------------------------------------------------------------
-- 3. The deck
-- Returns up to p_limit people the caller can see and hasn't liked, passed in
-- the last 30 days, or matched. p_college filters to one college (null = all).
-- p_exclude skips cards the client already holds. Only public profile fields:
-- no email, DOB, phone or account data.
-- ---------------------------------------------------------------------------
create function public.get_deck(p_college smallint default null, p_exclude uuid[] default '{}', p_limit integer default 5)
returns table (user_id uuid, nickname text, age integer, college_id smallint, college_name text,
               bio text, interests text[], photo_paths text[])
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not private.is_member(v_uid) then return; end if;
  -- Paging through the deck is limited to slow down scraping.
  if not private.user_rate_limit('deck', 120, 3600) then return; end if;

  return query
  select t.user_id, t.nickname,
         extract(year from age(private.today_ist(), a.dob))::integer,
         t.college_id, c.name, t.bio, t.interests,
         array(select ph.path from public.photos ph where ph.user_id = t.user_id order by ph.position)
  from public.profiles t
  join private.accounts a on a.user_id = t.user_id
  join public.colleges c on c.id = t.college_id
  where (p_college is null or t.college_id = p_college)
    and t.user_id <> all (coalesce(p_exclude, '{}'))
    and private.can_see(v_uid, t.user_id)
    and not exists (
      select 1 from public.swipes s
      where s.swiper = v_uid and s.target = t.user_id
        and (s.liked or s.created_at > now() - interval '30 days'))
    and not exists (
      select 1 from public.matches m
      where m.user_a = least(v_uid, t.user_id) and m.user_b = greatest(v_uid, t.user_id))
  order by random()
  limit least(greatest(coalesce(p_limit, 5), 1), 10);
end $$;
revoke execute on function public.get_deck(smallint, uuid[], integer) from public, anon;
grant execute on function public.get_deck(smallint, uuid[], integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Swipe. Returns jsonb {result, match_id?, i_move?}.
-- result: liked, passed, match, already, not_visible, rate_limited, not_member
-- ---------------------------------------------------------------------------
create function public.swipe(p_target uuid, p_like boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_a uuid;
  v_b uuid;
  v_first public.first_mover;
  v_match uuid;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_target is null or p_like is null then return jsonb_build_object('result', 'not_visible'); end if;
  if not private.is_member(v_uid) then return jsonb_build_object('result', 'not_member'); end if;
  if not private.user_rate_limit('swipe', 400, 86400) then return jsonb_build_object('result', 'rate_limited'); end if;
  if p_like and not private.user_rate_limit('like', 150, 86400) then return jsonb_build_object('result', 'rate_limited'); end if;
  -- Same answer whether the id doesn't exist or just isn't visible, so ids can't be probed.
  if not private.can_see(v_uid, p_target) then return jsonb_build_object('result', 'not_visible'); end if;

  insert into public.swipes as s (swiper, target, liked) values (v_uid, p_target, p_like)
  on conflict (swiper, target) do update
    set liked = excluded.liked, created_at = now()
    where not s.liked  -- a like is final; an old pass can become a like or a new pass
  ;
  if not found then return jsonb_build_object('result', 'already'); end if;
  if not p_like then return jsonb_build_object('result', 'passed'); end if;

  if not exists (select 1 from public.swipes where swiper = p_target and target = v_uid and liked) then
    return jsonb_build_object('result', 'liked');
  end if;

  v_a := least(v_uid, p_target);
  v_b := greatest(v_uid, p_target);
  v_first := private.first_mover_for(v_a, v_b);
  insert into public.matches (user_a, user_b, first_mover, opener_deadline)
  values (v_a, v_b, v_first, case when v_first = 'either' then null else now() + interval '24 hours' end)
  on conflict (user_a, user_b) do nothing
  returning id into v_match;
  if v_match is null then return jsonb_build_object('result', 'already'); end if;
  return jsonb_build_object('result', 'match', 'match_id', v_match, 'i_move',
    case when v_first = 'either' then 'either'
         when (v_first = 'a' and v_a = v_uid) or (v_first = 'b' and v_b = v_uid) then 'me'
         else 'them' end);
end $$;
revoke execute on function public.swipe(uuid, boolean) from public, anon;
grant execute on function public.swipe(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. My matches, with the other person's public card fields.
-- i_move: 'me' (I must send the first message), 'them', 'either', or 'open'
-- once someone has messaged. Expired and blocked matches are left out.
-- ---------------------------------------------------------------------------
create function public.my_matches()
returns table (match_id uuid, user_id uuid, nickname text, age integer, college_name text,
               photo_path text, i_move text, opener_deadline timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, o.user_id, o.nickname,
         extract(year from age(private.today_ist(), a.dob))::integer,
         c.name,
         (select ph.path from public.photos ph where ph.user_id = o.user_id order by ph.position limit 1),
         case
           when m.opened_at is not null then 'open'
           when m.first_mover = 'either' then 'either'
           when (m.first_mover = 'a' and m.user_a = auth.uid()) or (m.first_mover = 'b' and m.user_b = auth.uid()) then 'me'
           else 'them'
         end,
         m.opener_deadline, m.created_at
  from public.matches m
  join public.profiles o on o.user_id = case when m.user_a = auth.uid() then m.user_b else m.user_a end
  join private.accounts a on a.user_id = o.user_id and a.status = 'active'
  join public.colleges c on c.id = o.college_id
  where auth.uid() in (m.user_a, m.user_b)
    and private.match_is_live(m)
    and not private.is_blocked_either_way(m.user_a, m.user_b)
  order by m.created_at desc
$$;
revoke execute on function public.my_matches() from public, anon;
grant execute on function public.my_matches() to authenticated;

-- Server/cron: mark overdue first-move matches as expired. Returns how many.
create function public.expire_overdue_matches()
returns integer language sql security definer set search_path = '' as $$
  with done as (
    update public.matches set status = 'expired', ended_at = now()
    where status = 'active' and opened_at is null and opener_deadline <= now()
    returning 1
  )
  select count(*)::integer from done
$$;
revoke execute on function public.expire_overdue_matches() from public, anon, authenticated;
grant execute on function public.expire_overdue_matches() to service_role;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
