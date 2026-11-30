-- lowkey 0010: either person can message first after a match
--
-- Removes the woman-first rule and its 24-hour opener deadline. Every rule
-- already treats first_mover = 'either' as "no deadline, anyone may send":
--   swipe()          only sets opener_deadline for 'a'/'b' matches,
--   can_send()       only returns not_your_move for 'a'/'b' matches,
--   match_is_live()  only expires matches that have a deadline.
-- So new matches become 'either' here, and existing active matches are opened
-- up below. Nothing is dropped or deleted; matches that already expired stay
-- expired (both people had moved on).

create or replace function private.first_mover_for(p_a uuid, p_b uuid)
returns public.first_mover language sql stable security definer set search_path = '' as $$
  select 'either'::public.first_mover
$$;

-- Active matches still waiting for her first message: anyone may now start.
-- (first_mover = 'either' requires opener_deadline to be null; the check
-- constraint on matches holds.)
update public.matches
   set first_mover = 'either', opener_deadline = null
 where status = 'active' and first_mover <> 'either';

revoke all on all functions in schema private from public, anon, authenticated;
