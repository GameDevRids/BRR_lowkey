-- lowkey 0008: temporary "open signup" testing mode (OFF by default)
--
-- While private.settings.open_signup_until is in the future, any email can
-- sign up. Non-college emails join test_college_id and are flagged is_test.
-- When the time passes the mode switches itself off: no new test sign-ups,
-- and existing test accounts stop counting as members (hidden from everyone,
-- can't swipe, message or call) until the mode is on again or they are deleted.
-- Real college emails behave exactly as before, in both states.
--
-- Turn on / off: supabase/snippets/open_signup_on.sql, open_signup_off.sql
-- Remove test accounts before launch: test_accounts_preview.sql, then test_accounts_delete.sql

create table private.settings (
  id boolean primary key default true check (id),  -- exactly one row
  open_signup_until timestamptz,                   -- null = off
  test_college_id smallint references public.colleges(id)  -- set by open_signup_on.sql; null keeps the mode shut
);
insert into private.settings default values;

alter table private.accounts add column is_test boolean not null default false;
create index accounts_test_idx on private.accounts (user_id) where is_test;

create function private.open_signup_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select open_signup_until > now() from private.settings), false)
$$;

-- The real college for an email's domain (what college_for_email used to be).
create function private.real_college_for_email(p_email text)
returns smallint language sql stable set search_path = '' as $$
  select d.college_id from private.college_domains d
  where d.domain = split_part(private.normalize_email(p_email), '@', 2)
$$;

-- Used by the sign-up hook, signup_college and the new-user trigger, so all
-- three gates open and close together. normalize_email still rejects strings
-- that aren't emails.
create or replace function private.college_for_email(p_email text)
returns smallint language sql stable security definer set search_path = '' as $$
  select coalesce(
    private.real_college_for_email(p_email),
    case when private.normalize_email(p_email) is not null and private.open_signup_active()
         then (select test_college_id from private.settings) end)
$$;

create or replace function private.on_auth_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_college smallint := private.college_for_email(new.email);
begin
  if v_college is null then
    raise exception 'email domain not allowed' using errcode = '42501';
  end if;
  insert into private.accounts (user_id, college_id, is_test)
  values (new.id, v_college, private.real_college_for_email(new.email) is null);
  return new;
end $$;

-- Test accounts count as members only while the mode is on.
create or replace function private.is_member(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.accounts a
                 where a.user_id = p_uid and a.status = 'active'
                   and (not a.is_test or private.open_signup_active()))
     and private.profile_complete(p_uid)
$$;

create or replace function public.is_active_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.accounts a
    where a.user_id = auth.uid() and a.status = 'active'
      and (not a.is_test or private.open_signup_active())
  )
$$;

-- my_account also says whether this is a test account, and reports
-- 'test_ended' once the mode is off (the app then shows the closed-account page).
drop function public.my_account();
create function public.my_account()
returns table (status text, college_id smallint, college_name text, dob date, age integer,
               onboarded_at timestamptz, profile_complete boolean, is_test boolean)
language sql stable security definer set search_path = '' as $$
  select case when a.is_test and not private.open_signup_active() then 'test_ended' else a.status::text end,
         a.college_id, c.name, a.dob,
         case when a.dob is null then null
              else extract(year from age(private.today_ist(), a.dob))::integer end,
         a.onboarded_at,
         private.profile_complete(a.user_id),
         a.is_test
  from private.accounts a join public.colleges c on c.id = a.college_id
  where a.user_id = auth.uid()
$$;
revoke execute on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

-- Server-only: when testing mode ends (null = off). The join page shows the
-- label and the join action relaxes the per-IP code limit while it's on.
create function public.open_signup_until()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select open_signup_until from private.settings where open_signup_until > now()
$$;
revoke execute on function public.open_signup_until() from public, anon, authenticated;
grant execute on function public.open_signup_until() to service_role;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
