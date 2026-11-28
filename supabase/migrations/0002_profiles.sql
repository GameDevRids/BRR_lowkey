-- lowkey 0002: profiles and photos
-- Nickname, bio, interests, gender, who to show, and up to six photos.
-- Photos live in a private Storage bucket. Only the server (service role)
-- uploads, deletes and signs them, after checking who is asking. Other users
-- can't read profiles yet; the swipe deck (0003) adds that through a function.

-- ---------------------------------------------------------------------------
-- 1. Types and the profile table
-- ---------------------------------------------------------------------------
create type public.gender as enum ('woman', 'man', 'nonbinary');

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  college_id smallint not null references public.colleges(id),
  nickname text not null check (char_length(nickname) between 1 and 20),
  bio text not null default '' check (char_length(bio) <= 300),
  gender public.gender not null,
  show_me public.gender[] not null check (cardinality(show_me) between 1 and 3),
  interests text[] not null default '{}' check (cardinality(interests) <= 8),
  -- Visibility switches. Phase 6 adds the functions that change them.
  paused boolean not null default false,
  hide_own_college boolean not null default false,
  gender_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- Owners read their own row. Every write goes through the functions below.
grant select on public.profiles to authenticated;
create policy profiles_read_own on public.profiles for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 2. Photos (metadata only; the image is in Storage)
-- ---------------------------------------------------------------------------
create table public.photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  path text not null unique,
  position smallint not null check (position between 0 and 5),
  width integer not null check (width between 1 and 4000),
  height integer not null check (height between 1 and 4000),
  created_at timestamptz not null default now(),
  unique (user_id, position) deferrable initially immediate,
  -- The object must sit in the owner's own folder: <user_id>/<uuid>.webp
  check (path ~ ('^' || user_id::text || '/[0-9a-f-]{36}\.webp$'))
);
create index photos_user_idx on public.photos (user_id, position);
alter table public.photos enable row level security;

grant select on public.photos to authenticated;
create policy photos_read_own on public.photos for select to authenticated
  using (user_id = auth.uid());

-- Files waiting to be removed from Storage. The server deletes them right
-- away; a scheduled sweep (phase 4) retries anything that failed.
create table private.media_deletions (
  bucket text not null,
  path text not null,
  queued_at timestamptz not null default now(),
  attempts integer not null default 0,
  primary key (bucket, path)
);

-- ---------------------------------------------------------------------------
-- 3. Storage bucket: private, WebP only, 2 MB after re-encoding.
-- No storage.objects policies are created, so anon and authenticated users
-- cannot list, read, upload or delete anything in it.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 2097152, array['image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 4. Helpers
-- ---------------------------------------------------------------------------
-- Trims, collapses inner whitespace and removes control characters.
create function private.clean_text(p text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(coalesce(p, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g')
$$;

-- Same, but keeps single line breaks (for bios).
create function private.clean_multiline(p text)
returns text language sql immutable set search_path = '' as $$
  select trim(regexp_replace(
    regexp_replace(regexp_replace(coalesce(p, ''), E'\r\n?', E'\n', 'g'), E'[\\x01-\\x09\\x0B-\\x1F\\x7F]', ' ', 'g'),
    E'\n{3,}', E'\n\n', 'g'))
$$;

create function private.profile_complete(p_uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where user_id = p_uid)
     and exists (select 1 from public.photos where user_id = p_uid)
$$;

-- ---------------------------------------------------------------------------
-- 5. Save my profile. Returns 'ok' or an error code (never raises for a user
-- mistake, so the rate-limit counter is kept).
-- Codes: ok, rate_limited, not_member, bad_nickname, bad_bio, bad_gender,
--        bad_show_me, bad_interests, gender_locked
-- ---------------------------------------------------------------------------
create function public.save_my_profile(
  p_nickname text,
  p_bio text,
  p_gender public.gender,
  p_show_me public.gender[],
  p_interests text[]
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_college smallint;
  v_nick text := trim(private.clean_text(p_nickname));
  v_bio text := private.clean_multiline(p_bio);
  v_interests text[];
  v_show public.gender[];
  v_old public.profiles;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not private.user_rate_limit('profile_save', 30, 3600) then return 'rate_limited'; end if;

  select college_id into v_college from private.accounts where user_id = v_uid and status = 'active';
  if not found then return 'not_member'; end if;

  if char_length(v_nick) not between 1 and 20 then return 'bad_nickname'; end if;
  if char_length(v_bio) > 300 then return 'bad_bio'; end if;
  if p_gender is null then return 'bad_gender'; end if;

  select array_agg(distinct g order by g) into v_show from unnest(p_show_me) g where g is not null;
  if v_show is null then return 'bad_show_me'; end if;

  -- Lower-case, trimmed, de-duplicated, 1–24 characters each, at most 8.
  select coalesce(array_agg(t order by first_pos), '{}') into v_interests from (
    select lower(trim(private.clean_text(i))) as t, min(pos) as first_pos
    from unnest(coalesce(p_interests, '{}')) with ordinality as x(i, pos)
    group by 1
  ) s where t <> '';
  if cardinality(v_interests) > 8
     or exists (select 1 from unnest(v_interests) t where char_length(t) > 24) then
    return 'bad_interests';
  end if;

  select * into v_old from public.profiles where user_id = v_uid for update;
  if found then
    -- Gender decides who messages first, so it can change at most once in 30 days.
    if v_old.gender <> p_gender and v_old.gender_changed_at > now() - interval '30 days' then
      return 'gender_locked';
    end if;
    update public.profiles set
      nickname = v_nick, bio = v_bio, show_me = v_show, interests = v_interests,
      gender_changed_at = case when gender <> p_gender then now() else gender_changed_at end,
      gender = p_gender, updated_at = now()
    where user_id = v_uid;
  else
    insert into public.profiles (user_id, college_id, nickname, bio, gender, show_me, interests)
    values (v_uid, v_college, v_nick, v_bio, p_gender, v_show, v_interests);
  end if;
  return 'ok';
end $$;
revoke execute on function public.save_my_profile(text, text, public.gender, public.gender[], text[]) from public, anon;
grant execute on function public.save_my_profile(text, text, public.gender, public.gender[], text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Photos. The server uploads the re-encoded file with the service role, then
-- registers it here. Users can't call this, so they can't point a photo row at
-- a file they didn't upload through our EXIF-stripping pipeline.
-- Codes: ok, not_member, too_many
-- ---------------------------------------------------------------------------
create function public.register_photo(p_user uuid, p_path text, p_width integer, p_height integer)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_pos smallint;
begin
  if not exists (select 1 from private.accounts where user_id = p_user and status = 'active') then
    return 'not_member';
  end if;
  -- One upload at a time per user, so two at once can't take the same slot.
  perform pg_advisory_xact_lock(hashtext('photos:' || p_user::text));
  select min(p) into v_pos from generate_series(0, 5) p
   where p not in (select position from public.photos where user_id = p_user);
  if v_pos is null then return 'too_many'; end if;
  insert into public.photos (user_id, path, position, width, height) values (p_user, p_path, v_pos, p_width, p_height);
  return 'ok';
end $$;
revoke execute on function public.register_photo(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.register_photo(uuid, text, integer, integer) to service_role;

-- How many photos I have (to refuse a 7th upload before doing any work).
create function public.my_photo_count()
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.photos where user_id = auth.uid()
$$;
revoke execute on function public.my_photo_count() from public, anon;
grant execute on function public.my_photo_count() to authenticated;

-- Deletes one of my photos and queues its file for removal. Returns the path
-- (for the server to delete now), or null if it isn't mine.
create function public.delete_my_photo(p_photo uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_path text;
begin
  delete from public.photos where id = p_photo and user_id = auth.uid() returning path into v_path;
  if v_path is null then return null; end if;
  insert into private.media_deletions (bucket, path) values ('photos', v_path) on conflict do nothing;
  -- Close the gap so positions stay 0..n-1.
  set constraints all deferred;
  update public.photos p set position = s.rn - 1
    from (select id, row_number() over (order by position) as rn from public.photos where user_id = auth.uid()) s
   where p.id = s.id;
  return v_path;
end $$;
revoke execute on function public.delete_my_photo(uuid) from public, anon;
grant execute on function public.delete_my_photo(uuid) to authenticated;

-- Reorders my photos. p_ids must be exactly my photo ids, first = main photo.
create function public.reorder_my_photos(p_ids uuid[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if p_ids is null
     or cardinality(p_ids) <> (select count(*) from public.photos where user_id = v_uid)
     or cardinality(p_ids) <> (select count(distinct x) from unnest(p_ids) x)
     or exists (select 1 from unnest(p_ids) x where x not in (select id from public.photos where user_id = v_uid)) then
    return false;
  end if;
  set constraints all deferred;
  update public.photos p set position = o.pos - 1
    from unnest(p_ids) with ordinality as o(id, pos)
   where p.id = o.id and p.user_id = v_uid;
  return true;
end $$;
revoke execute on function public.reorder_my_photos(uuid[]) from public, anon;
grant execute on function public.reorder_my_photos(uuid[]) to authenticated;

-- Server-only: clears a queued deletion once the file is gone from Storage.
create function public.media_deleted(p_bucket text, p_path text)
returns void language sql security definer set search_path = '' as $$
  delete from private.media_deletions where bucket = p_bucket and path = p_path
$$;
revoke execute on function public.media_deleted(text, text) from public, anon, authenticated;
grant execute on function public.media_deleted(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. my_account now also says whether the profile is set up.
-- ---------------------------------------------------------------------------
drop function public.my_account();
create function public.my_account()
returns table (status text, college_id smallint, college_name text, dob date, age integer,
               onboarded_at timestamptz, profile_complete boolean)
language sql stable security definer set search_path = '' as $$
  select a.status::text, a.college_id, c.name, a.dob,
         case when a.dob is null then null
              else extract(year from age(private.today_ist(), a.dob))::integer end,
         a.onboarded_at,
         private.profile_complete(a.user_id)
  from private.accounts a join public.colleges c on c.id = a.college_id
  where a.user_id = auth.uid()
$$;
revoke execute on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
