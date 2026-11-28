-- lowkey 0001: auth foundation
-- Deny-by-default access, college email allowlist, private account data,
-- 18+ onboarding, separate consents, rate limits and an append-only audit log.
--
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to read top to
-- bottom: nothing here touches data outside the objects it creates.

-- ---------------------------------------------------------------------------
-- 1. Deny by default
-- Supabase grants anon/authenticated full table rights and EXECUTE on new
-- functions in `public` by default. Turn that off, so every grant below is
-- deliberate.
-- ---------------------------------------------------------------------------
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;

-- The private schema is never exposed through the Data API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Colleges and the email domain allowlist
-- ---------------------------------------------------------------------------
create table public.colleges (
  id smallint primary key,
  name text not null unique check (length(name) between 2 and 80),
  short_name text not null unique check (length(short_name) between 2 and 24)
);
alter table public.colleges enable row level security;

-- Domains are kept apart so clients can list colleges without the domain list.
-- Exact match only: list every subdomain a college uses (e.g. student.x.ac.in).
create table private.college_domains (
  domain text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  college_id smallint not null references public.colleges(id) on delete cascade
);

grant select (id, name, short_name) on public.colleges to anon, authenticated;
create policy colleges_read on public.colleges for select to anon, authenticated using (true);

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------
-- Lower-cases and trims, and drops a +tag so one inbox can't hold two accounts.
create function private.normalize_email(p_email text)
returns text language sql immutable set search_path = '' as $$
  select case
    when position('@' in coalesce(p_email, '')) = 0 then null
    else regexp_replace(split_part(lower(trim(p_email)), '@', 1), '\+.*$', '')
         || '@' || split_part(lower(trim(p_email)), '@', 2)
  end
$$;

create function private.email_hash(p_email text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(private.normalize_email(p_email), 'UTF8')), 'hex')
$$;

create function private.college_for_email(p_email text)
returns smallint language sql stable set search_path = '' as $$
  select d.college_id from private.college_domains d
  where d.domain = split_part(private.normalize_email(p_email), '@', 2)
$$;

-- Today's date in India, used for the age check.
create function private.today_ist()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- ---------------------------------------------------------------------------
-- 4. Private account data (never readable by other users)
-- ---------------------------------------------------------------------------
create type private.account_status as enum ('pending', 'active', 'age_locked', 'banned', 'deleted');

create table private.accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  college_id smallint not null references public.colleges(id),
  status private.account_status not null default 'pending',
  dob date check (dob > date '1900-01-01'),
  age_method text check (age_method in ('self_declared', 'digilocker')),
  age_checked_at timestamptz,
  onboarded_at timestamptz,
  created_at timestamptz not null default now()
);

-- Hashes of banned emails, so a banned person can't sign up again.
-- Only the hash is kept, not the address.
create table private.ban_hashes (
  email_hash text primary key,
  banned_at timestamptz not null default now()
);

-- True when the caller is an onboarded, active member. Every later policy uses it.
create function public.is_active_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.accounts a
    where a.user_id = auth.uid() and a.status = 'active'
  )
$$;
revoke execute on function public.is_active_member() from public, anon;
grant execute on function public.is_active_member() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Auth hook: refuse sign-ups from outside the three colleges
-- Configure in Dashboard > Authentication > Hooks > "Before User Created"
-- (Postgres function: public.hook_before_user_created).
-- ---------------------------------------------------------------------------
create function public.hook_before_user_created(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_email text := event #>> '{user,email}';
begin
  if v_email is null or private.college_for_email(v_email) is null then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'Use your college email from one of the three partner colleges.'));
  end if;
  if exists (select 1 from private.ban_hashes b where b.email_hash = private.email_hash(v_email)) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403,
      'message', 'This email can''t be used to join lowkey.'));
  end if;
  return '{}'::jsonb;
end $$;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;

-- Lets the server tell a student which college their email belongs to before
-- sending a code. Server-only (service role); returns null when not allowed.
create function public.signup_college(p_email text)
returns smallint language sql stable security definer set search_path = '' as $$
  select private.college_for_email(p_email)
  where not exists (select 1 from private.ban_hashes b where b.email_hash = private.email_hash(p_email))
$$;
revoke execute on function public.signup_college(text) from public, anon, authenticated;
grant execute on function public.signup_college(text) to service_role;

-- Second line of defence: even if the hook is switched off, an auth user
-- with an outside email can't get an account row (and so can't do anything).
create function private.on_auth_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_college smallint := private.college_for_email(new.email);
begin
  if v_college is null then
    raise exception 'email domain not allowed' using errcode = '42501';
  end if;
  insert into private.accounts (user_id, college_id) values (new.id, v_college);
  return new;
end $$;

create trigger lowkey_on_auth_user_created
  after insert on auth.users
  for each row execute function private.on_auth_user_created();

-- ---------------------------------------------------------------------------
-- 6. Consent records (DPDP: specific, separate, withdrawable)
-- ---------------------------------------------------------------------------
create table public.consents (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('core_processing', 'community_rules')),
  notice_version text not null check (length(notice_version) between 1 and 32),
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index consents_user_idx on public.consents (user_id);
alter table public.consents enable row level security;

-- Users can read their own consent history. All writes go through functions.
grant select on public.consents to authenticated;
create policy consents_read_own on public.consents for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 7. Audit log (append-only; no message text, emails or DOBs in `meta`)
-- ---------------------------------------------------------------------------
create table private.audit_log (
  id bigint generated always as identity primary key,
  actor uuid,
  action text not null,
  target uuid,
  meta jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);

create function private.audit(p_actor uuid, p_action text, p_target uuid, p_meta jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into private.audit_log (actor, action, target, meta) values (p_actor, p_action, p_target, p_meta)
$$;

create function private.audit_log_is_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end $$;
create trigger audit_log_no_update before update or delete on private.audit_log
  for each row execute function private.audit_log_is_append_only();
create trigger audit_log_no_truncate before truncate on private.audit_log
  for each statement execute function private.audit_log_is_append_only();

-- ---------------------------------------------------------------------------
-- 8. Rate limits (fixed window; keys are hashes, never raw emails or IPs)
-- ---------------------------------------------------------------------------
create table private.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

-- Returns true when the action is allowed. Server-only (service role).
create function public.rate_limit_hit(p_key text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  if p_key is null or length(p_key) > 200 or p_max < 1 or p_window_seconds < 1 then
    raise exception 'bad rate limit arguments' using errcode = '22023';
  end if;
  insert into private.rate_limits as r (key, window_start, hits) values (p_key, v_window, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  return v_hits <= p_max;
end $$;
revoke execute on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

-- Per-user limit for functions called with the user's own session.
-- Returns false when over the limit. Callers must RETURN an error code rather
-- than RAISE, because raising rolls back the counter along with everything else.
create function private.user_rate_limit(p_action text, p_max integer, p_window_seconds integer)
returns boolean language sql security definer set search_path = '' as $$
  select public.rate_limit_hit('u:' || auth.uid()::text || ':' || p_action, p_max, p_window_seconds)
$$;

-- ---------------------------------------------------------------------------
-- 9. Onboarding: server-side 18+ check and the two separate consents
-- Returns 'ok' or an error code. It never raises for a user mistake, so the
-- under-18 lock and the rate-limit counter are kept (a raise would undo them).
-- Codes: ok, rate_limited, no_account, age_locked, already_done, bad_dob,
--        consent_missing, bad_notice, under_18
-- ---------------------------------------------------------------------------
create function public.complete_onboarding(
  p_dob date,
  p_core_consent boolean,
  p_rules_accepted boolean,
  p_notice_version text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_acc private.accounts;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if not private.user_rate_limit('onboarding', 10, 3600) then
    return 'rate_limited';
  end if;

  select * into v_acc from private.accounts where user_id = v_uid for update;
  if not found then return 'no_account'; end if;
  if v_acc.status = 'age_locked' then return 'age_locked'; end if;
  if v_acc.status <> 'pending' then return 'already_done'; end if;
  if p_dob is null or p_dob > private.today_ist() or p_dob <= date '1900-01-01' then
    return 'bad_dob';
  end if;
  if coalesce(p_core_consent, false) is false or coalesce(p_rules_accepted, false) is false then
    return 'consent_missing';
  end if;
  if p_notice_version is null or length(p_notice_version) not between 1 and 32 then
    return 'bad_notice';
  end if;

  -- Under 18 in India today: lock the account. A second try with a different
  -- date is not allowed; our team checks age another way. The rejected date
  -- is not stored.
  if p_dob > (private.today_ist() - interval '18 years')::date then
    update private.accounts set status = 'age_locked', age_checked_at = now() where user_id = v_uid;
    perform private.audit(v_uid, 'onboarding.age_locked', v_uid);
    return 'under_18';
  end if;

  update private.accounts
     set dob = p_dob, age_method = 'self_declared', age_checked_at = now(),
         onboarded_at = now(), status = 'active'
   where user_id = v_uid;

  insert into public.consents (user_id, purpose, notice_version) values
    (v_uid, 'core_processing', p_notice_version),
    (v_uid, 'community_rules', p_notice_version);

  perform private.audit(v_uid, 'onboarding.completed', v_uid, jsonb_build_object('notice_version', p_notice_version));
  return 'ok';
end $$;
revoke execute on function public.complete_onboarding(date, boolean, boolean, text) from public, anon;
grant execute on function public.complete_onboarding(date, boolean, boolean, text) to authenticated;

-- The caller's own account summary. Email stays in auth; DOB only goes to its owner.
create function public.my_account()
returns table (status text, college_id smallint, college_name text, dob date, age integer, onboarded_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.status::text, a.college_id, c.name, a.dob,
         case when a.dob is null then null
              else extract(year from age(private.today_ist(), a.dob))::integer end,
         a.onboarded_at
  from private.accounts a join public.colleges c on c.id = a.college_id
  where a.user_id = auth.uid()
$$;
revoke execute on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

-- Explicit: the Data API roles get nothing in `private`.
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
