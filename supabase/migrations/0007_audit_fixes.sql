-- lowkey 0007: fixes from the November 2026 audit
--
-- 1. get_deck writes a rate-limit row, so it must be VOLATILE. PostgREST runs
--    STABLE functions in a read-only transaction, where that write fails and
--    the deck never loads.
-- 2. Two people liking each other at the same moment both got "liked" and no
--    match (each check ran before the other's like was committed).
-- 3. Two people pressing call at once: the second now answers the first's call
--    instead of joining a call that stays "ringing" and is later marked missed.
-- 4. Age-locked accounts could be deleted and signed up again with a new date
--    of birth. Deleting still works (erasure), but the email's hash is kept so
--    the same address can't join again.
-- 5. Complaint deadlines follow the IT Rules as amended in 2026 (in force
--    20 February 2026): grievances resolved in 7 days; complaints asking for
--    content to be removed, and user reports, within 36 hours.

-- 1 -------------------------------------------------------------------------
alter function public.get_deck(smallint, uuid[], integer) volatile;

-- 2 -------------------------------------------------------------------------
create or replace function public.swipe(p_target uuid, p_like boolean)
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
  if not private.can_see(v_uid, p_target) then return jsonb_build_object('result', 'not_visible'); end if;

  v_a := least(v_uid, p_target);
  v_b := greatest(v_uid, p_target);
  -- One swipe per pair at a time, so the "did they like me?" check below sees
  -- a like the other person committed a moment ago.
  perform pg_advisory_xact_lock(hashtext('pair:' || v_a::text || v_b::text));

  insert into public.swipes as s (swiper, target, liked) values (v_uid, p_target, p_like)
  on conflict (swiper, target) do update
    set liked = excluded.liked, created_at = now()
    where not s.liked
  ;
  if not found then return jsonb_build_object('result', 'already'); end if;
  if not p_like then return jsonb_build_object('result', 'passed'); end if;

  if not exists (select 1 from public.swipes where swiper = p_target and target = v_uid and liked) then
    return jsonb_build_object('result', 'liked');
  end if;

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

-- 3 -------------------------------------------------------------------------
create or replace function public.start_call(p_match uuid)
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
  update public.calls set status = 'missed', ended_at = now()
   where match_id = p_match and status = 'ringing' and started_at <= now() - interval '45 seconds';

  select * into v_call from public.calls
   where match_id = p_match and status in ('ringing', 'active')
   order by started_at desc limit 1;
  if found then
    -- They are already calling me: pressing call answers it.
    if v_call.status = 'ringing' and v_call.callee = v_uid then
      update public.calls set status = 'active', answered_at = now() where id = v_call.id;
    end if;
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

-- 4 -------------------------------------------------------------------------
alter table private.ban_hashes
  add column reason text not null default 'banned' check (reason in ('banned', 'age_locked'));

create or replace function public.prepare_account_deletion()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  -- An age-locked person may delete their account, but not come back with a
  -- new date of birth. Only the email's hash is kept (as for bans).
  insert into private.ban_hashes (email_hash, reason)
    select private.email_hash(u.email), 'age_locked'
    from auth.users u join private.accounts a on a.user_id = u.id
    where u.id = v_uid and a.status = 'age_locked' and u.email is not null
  on conflict do nothing;
  update public.consents set withdrawn_at = now() where user_id = v_uid and withdrawn_at is null;
  update private.accounts set status = 'deleted' where user_id = v_uid and status <> 'banned';
  insert into private.media_deletions (bucket, path)
    select 'photos', path from public.photos where user_id = v_uid
  on conflict do nothing;
  perform private.end_relationship(v_uid, other)
    from (select case when user_a = v_uid then user_b else user_a end as other
          from public.matches where v_uid in (user_a, user_b)) s;
  perform private.audit(v_uid, 'account.deletion_requested', v_uid);
  return jsonb_build_object('result', 'ok');
end $$;
revoke execute on function public.prepare_account_deletion() from public, anon;
grant execute on function public.prepare_account_deletion() to authenticated;

-- 5 -------------------------------------------------------------------------
-- Existing open cases keep the deadlines they were given.
update private.deadlines set resolve_hours = 36,
  note = 'IT Rules 3(2) as amended 2026: complaints asking for content removal resolved within 36 hours (was 72). VERIFY.'
 where category = 'content';
update private.deadlines set resolve_hours = 36,
  note = 'Internal: user reports handled like content-removal complaints, within 36 hours.'
 where category = 'report';
update private.deadlines set resolve_hours = 168,
  note = 'IT Rules 3(2) as amended 2026: acknowledge in 24 hours, resolve in 7 days (was 15). VERIFY.'
 where category in ('account', 'other');
update private.deadlines set resolve_hours = 168,
  note = 'DPDP rights request, handled on the 7-day grievance clock (the DPDP Rules allow longer). VERIFY.'
 where category = 'data_rights';

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
