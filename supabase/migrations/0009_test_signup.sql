-- lowkey 0009: testing mode uses email + password (OFF by default)
--
-- One setting, private.settings.test_signup_until (was open_signup_until in
-- 0008). While it is in the future:
--   * /join offers "Create account" and "Sign in" with email + password; the
--     server creates users with the admin API (email_confirm true, no emails);
--   * any email may join; every account created this way is a test account
--     (app_metadata.lowkey_test = true), as is any non-college email;
--   * test accounts stop counting as members the moment the time passes.
-- While off, only the college-email code flow works, exactly as before.

alter table private.settings rename column open_signup_until to test_signup_until;

-- Same names as 0008 so every caller keeps working; only the column changed.
create or replace function private.open_signup_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select test_signup_until > now() from private.settings), false)
$$;

create or replace function public.open_signup_until()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select test_signup_until from private.settings where test_signup_until > now()
$$;

-- Accounts the server created with a password (app_metadata is writable only
-- with the service role) are test accounts even with a college email, so no
-- password account survives testing as a real member.
create or replace function private.on_auth_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_college smallint := private.college_for_email(new.email);
begin
  if v_college is null then
    raise exception 'email domain not allowed' using errcode = '42501';
  end if;
  insert into private.accounts (user_id, college_id, is_test)
  values (new.id, v_college,
          private.real_college_for_email(new.email) is null
          or coalesce(new.raw_app_meta_data ->> 'lowkey_test', '') = 'true');
  return new;
end $$;

revoke all on all functions in schema private from public, anon, authenticated;
