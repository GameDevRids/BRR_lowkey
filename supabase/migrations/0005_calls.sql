-- lowkey 0005: in-app voice calls (WebRTC through LiveKit)
--
-- Calls are audio only and never recorded. Only call metadata is stored (who
-- called, when it rang, was answered and ended) and it is deleted after 30
-- days. Audio goes through the LiveKit server (an SFU), so neither person sees
-- the other's IP address, and phone numbers are never involved.

create type public.call_status as enum ('ringing', 'active', 'ended', 'missed', 'declined');

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  caller uuid not null references auth.users(id) on delete cascade,
  callee uuid not null references auth.users(id) on delete cascade,
  status public.call_status not null default 'ringing',
  started_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz,
  check (caller <> callee)
);
create index calls_match_idx on public.calls (match_id, started_at desc);
create index calls_callee_idx on public.calls (callee, started_at desc);
alter table public.calls enable row level security;

-- Each person sees only calls they are part of (used for the incoming-call
-- Realtime subscription). All writes go through functions.
grant select on public.calls to authenticated;
create policy calls_read_own on public.calls for select to authenticated
  using (auth.uid() in (caller, callee));

-- A ringing call nobody answered within 45 seconds counts as missed.
create function private.call_is_ringing(c public.calls)
returns boolean language sql stable set search_path = '' as $$
  select c.status = 'ringing' and c.started_at > now() - interval '45 seconds'
$$;

-- Calls need a live, unblocked match where messaging has started (so in a
-- woman–man match she has already sent the first message).
create function private.can_call(p_uid uuid, p_match uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  m public.matches;
begin
  if not private.is_member(p_uid) then return 'not_member'; end if;
  select * into m from public.matches where id = p_match and p_uid in (user_a, user_b);
  if not found then return 'no_match'; end if;
  if not private.match_is_live(m) then return 'expired'; end if;
  if private.is_blocked_either_way(m.user_a, m.user_b) then return 'blocked'; end if;
  if m.opened_at is null then return 'not_started'; end if;
  return 'ok';
end $$;

-- ---------------------------------------------------------------------------
-- Start a call. If one is already ringing or active in this match, returns it
-- instead (two people pressing call at once end up in the same room).
-- Returns jsonb {result, call_id?, role?} where role is 'caller' or 'callee'.
-- ---------------------------------------------------------------------------
create function public.start_call(p_match uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_check text;
  v_call public.calls;
  v_other uuid;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  v_check := private.can_call(v_uid, p_match);
  if v_check <> 'ok' then return jsonb_build_object('result', v_check); end if;

  perform pg_advisory_xact_lock(hashtext('call:' || p_match::text));
  -- Close stale rings first.
  update public.calls set status = 'missed', ended_at = now()
   where match_id = p_match and status = 'ringing' and started_at <= now() - interval '45 seconds';

  select * into v_call from public.calls
   where match_id = p_match and status in ('ringing', 'active')
   order by started_at desc limit 1;
  if found then
    return jsonb_build_object('result', 'ok', 'call_id', v_call.id,
      'role', case when v_call.caller = v_uid then 'caller' else 'callee' end);
  end if;

  if not private.user_rate_limit('call', 20, 3600) then return jsonb_build_object('result', 'rate_limited'); end if;
  select case when user_a = v_uid then user_b else user_a end into v_other from public.matches where id = p_match;
  insert into public.calls (match_id, caller, callee) values (p_match, v_uid, v_other) returning * into v_call;
  return jsonb_build_object('result', 'ok', 'call_id', v_call.id, 'role', 'caller');
end $$;
revoke execute on function public.start_call(uuid) from public, anon;
grant execute on function public.start_call(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Answer a call. Only the callee, only while it rings (or rejoin while active),
-- and only while the match is still callable.
-- Returns jsonb {result, match_id?}. result: ok, gone, or a can_call code.
-- ---------------------------------------------------------------------------
create function public.answer_call(p_call uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_call public.calls;
  v_check text;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select * into v_call from public.calls where id = p_call and v_uid in (caller, callee) for update;
  if not found then return jsonb_build_object('result', 'gone'); end if;
  v_check := private.can_call(v_uid, v_call.match_id);
  if v_check <> 'ok' then return jsonb_build_object('result', v_check); end if;

  if v_call.status = 'active' then
    return jsonb_build_object('result', 'ok', 'match_id', v_call.match_id);
  end if;
  if v_uid <> v_call.callee or not private.call_is_ringing(v_call) then
    return jsonb_build_object('result', 'gone');
  end if;
  update public.calls set status = 'active', answered_at = now() where id = p_call;
  return jsonb_build_object('result', 'ok', 'match_id', v_call.match_id);
end $$;
revoke execute on function public.answer_call(uuid) from public, anon;
grant execute on function public.answer_call(uuid) to authenticated;

-- The caller may join their own ringing call's room. Returns the match id if
-- the caller may still be in this call, else null.
create function public.caller_room_ok(p_call uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select c.match_id from public.calls c
  where c.id = p_call and c.caller = auth.uid()
    and (private.call_is_ringing(c) or c.status = 'active')
    and private.can_call(auth.uid(), c.match_id) = 'ok'
$$;
revoke execute on function public.caller_room_ok(uuid) from public, anon;
grant execute on function public.caller_room_ok(uuid) to authenticated;

-- End, decline or cancel a call. Either participant. Returns the new status.
create function public.end_call(p_call uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_call public.calls;
  v_status public.call_status;
begin
  select * into v_call from public.calls where id = p_call and v_uid in (caller, callee) for update;
  if not found then return null; end if;
  if v_call.status not in ('ringing', 'active') then return v_call.status::text; end if;
  v_status := case
    when v_call.status = 'active' then 'ended'
    when v_uid = v_call.callee then 'declined'
    else 'missed' end;
  update public.calls set status = v_status, ended_at = now() where id = p_call;
  return v_status::text;
end $$;
revoke execute on function public.end_call(uuid) from public, anon;
grant execute on function public.end_call(uuid) to authenticated;

-- Server-only, from the LiveKit webhook: the room closed, so the call is over.
create function public.call_room_finished(p_call uuid)
returns void language sql security definer set search_path = '' as $$
  update public.calls
     set status = case when status = 'active' then 'ended'::public.call_status else 'missed'::public.call_status end,
         ended_at = coalesce(ended_at, now())
   where id = p_call and status in ('ringing', 'active')
$$;
revoke execute on function public.call_room_finished(uuid) from public, anon, authenticated;
grant execute on function public.call_room_finished(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- The sweep also closes stale rings and deletes call metadata after 30 days.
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

  update public.calls set status = 'missed', ended_at = now()
   where status = 'ringing' and started_at <= now() - interval '45 seconds';
  update public.calls set status = 'ended', ended_at = now()
   where status = 'active' and answered_at <= now() - interval '6 hours';
  delete from public.calls where started_at <= now() - interval '30 days';

  return query
  select d.bucket, d.path from private.media_deletions d
  where d.not_before <= now()
  order by d.queued_at
  limit 500;
end $$;
revoke execute on function public.sweep_expired() from public, anon, authenticated;
grant execute on function public.sweep_expired() to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.calls;
  end if;
end $$;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
