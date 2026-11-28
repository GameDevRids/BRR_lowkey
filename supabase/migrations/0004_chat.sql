-- lowkey 0004: chat, voice notes, disappearing and view-once messages
--
-- Every message disappears 24 hours after it is sent. A view-once message
-- disappears for both people as soon as the recipient opens it (or after 24
-- hours if never opened). Expiry is enforced three ways:
--   1. RLS hides any message past expires_at, even before it is deleted;
--   2. sweep_expired() deletes rows and queues their files (run every 5 min);
--   3. the server deletes queued files from Storage (/api/cron/sweep).
-- Report evidence and legally required records are kept separately (phase 6),
-- never in these tables.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  sender uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('text', 'voice')),
  mode text not null check (mode in ('24h', 'once')),
  -- For view-once messages these stay null; the content is in private.once_payloads.
  body text check (char_length(body) between 1 and 1000),
  media_path text,
  duration_ms integer check (duration_ms between 1 and 60000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  check (mode = 'once' or (kind = 'text') = (body is not null)),
  check (mode = 'once' or (kind = 'voice') = (media_path is not null)),
  check (mode = '24h' or (body is null and media_path is null))
);
create index messages_match_idx on public.messages (match_id, created_at);
create index messages_expiry_idx on public.messages (expires_at);
alter table public.messages enable row level security;

create table private.once_payloads (
  message_id uuid primary key references public.messages(id) on delete cascade,
  body text,
  media_path text
);

-- Deletions can wait a little (a view-once voice note must stay playable for
-- the minute its signed URL lasts).
alter table private.media_deletions add column not_before timestamptz not null default now();

-- ---------------------------------------------------------------------------
-- 2. Storage bucket for voice notes: private, no policies.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice', 'voice', false, 2097152, array['audio/webm', 'audio/ogg', 'audio/mp4'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 3. Who may read and send
-- ---------------------------------------------------------------------------
-- The caller is in this match, it is live, and neither person blocked the other.
create function public.in_live_match(p_match uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.matches m
    where m.id = p_match
      and auth.uid() in (m.user_a, m.user_b)
      and private.match_is_live(m)
      and not private.is_blocked_either_way(m.user_a, m.user_b)
  )
$$;
revoke execute on function public.in_live_match(uuid) from public, anon;
grant execute on function public.in_live_match(uuid) to authenticated;

grant select on public.messages to authenticated;
create policy messages_read_live on public.messages for select to authenticated
  using (expires_at > now() and (select public.in_live_match(match_id)));

-- Shared checks for sending. Returns 'ok' or an error code:
-- not_member, no_match, expired, blocked, not_your_move, rate_limited
create function private.can_send(p_sender uuid, p_match uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  m public.matches;
begin
  if not private.is_member(p_sender) then return 'not_member'; end if;
  select * into m from public.matches where id = p_match and p_sender in (user_a, user_b);
  if not found then return 'no_match'; end if;
  if not private.match_is_live(m) then return 'expired'; end if;
  if private.is_blocked_either_way(m.user_a, m.user_b) then return 'blocked'; end if;
  if m.opened_at is null and m.first_mover <> 'either'
     and p_sender <> (case m.first_mover when 'a' then m.user_a else m.user_b end) then
    return 'not_your_move';
  end if;
  return 'ok';
end $$;

-- Inserts a message (and its view-once payload) and opens the match.
create function private.insert_message(p_sender uuid, p_match uuid, p_kind text, p_mode text,
                                       p_body text, p_media text, p_duration integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.messages (match_id, sender, kind, mode, body, media_path, duration_ms)
  values (p_match, p_sender, p_kind, p_mode,
          case when p_mode = 'once' then null else p_body end,
          case when p_mode = 'once' then null else p_media end,
          p_duration)
  returning id into v_id;
  if p_mode = 'once' then
    insert into private.once_payloads (message_id, body, media_path) values (v_id, p_body, p_media);
  end if;
  update public.matches set opened_at = now() where id = p_match and opened_at is null;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Send a text message. Returns jsonb {result, id?}.
-- result: ok, bad_body, bad_mode, rate_limited, or a can_send code
-- ---------------------------------------------------------------------------
create function public.send_message(p_match uuid, p_body text, p_mode text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_body text := trim(private.clean_multiline(p_body));
  v_check text;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_mode not in ('24h', 'once') then return jsonb_build_object('result', 'bad_mode'); end if;
  if char_length(v_body) not between 1 and 1000 then return jsonb_build_object('result', 'bad_body'); end if;
  if not private.user_rate_limit('msg_min', 30, 60) or not private.user_rate_limit('msg_day', 2000, 86400) then
    return jsonb_build_object('result', 'rate_limited');
  end if;
  v_check := private.can_send(v_uid, p_match);
  if v_check <> 'ok' then return jsonb_build_object('result', v_check); end if;
  return jsonb_build_object('result', 'ok', 'id', private.insert_message(v_uid, p_match, 'text', p_mode, v_body, null, null));
end $$;
revoke execute on function public.send_message(uuid, text, text) from public, anon;
grant execute on function public.send_message(uuid, text, text) to authenticated;

-- Server-only: checks the sender may send to this match before the upload,
-- so a refused voice note never reaches Storage.
create function public.voice_send_check(p_sender uuid, p_match uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not public.rate_limit_hit('u:' || p_sender::text || ':voice', 20, 3600) then return 'rate_limited'; end if;
  return private.can_send(p_sender, p_match);
end $$;
revoke execute on function public.voice_send_check(uuid, uuid) from public, anon, authenticated;
grant execute on function public.voice_send_check(uuid, uuid) to service_role;

-- Server-only: registers a voice note the server has already checked and
-- uploaded to voice/<match_id>/<uuid>.<ext>. Re-checks the send rules.
create function public.register_voice_message(p_sender uuid, p_match uuid, p_path text, p_duration integer, p_mode text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_check text;
begin
  if p_mode not in ('24h', 'once') then return jsonb_build_object('result', 'bad_mode'); end if;
  if p_path is null or p_path !~ ('^' || p_match::text || '/[0-9a-f-]{36}\.(webm|ogg|m4a)$') then
    return jsonb_build_object('result', 'bad_path');
  end if;
  v_check := private.can_send(p_sender, p_match);
  if v_check <> 'ok' then return jsonb_build_object('result', v_check); end if;
  return jsonb_build_object('result', 'ok', 'id',
    private.insert_message(p_sender, p_match, 'voice', p_mode, null, p_path, least(greatest(coalesce(p_duration, 1), 1), 60000)));
end $$;
revoke execute on function public.register_voice_message(uuid, uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.register_voice_message(uuid, uuid, text, integer, text) to service_role;

-- The storage path of a (24-hour) voice note the caller may play, or null.
-- The server signs it for 60 seconds.
create function public.voice_path_for(p_message uuid)
returns text language sql stable security definer set search_path = '' as $$
  select msg.media_path from public.messages msg
  where msg.id = p_message and msg.kind = 'voice' and msg.mode = '24h'
    and msg.expires_at > now() and public.in_live_match(msg.match_id)
$$;
revoke execute on function public.voice_path_for(uuid) from public, anon;
grant execute on function public.voice_path_for(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Open a view-once message. Only the recipient, only once. The message is
-- deleted for both people in the same step. A voice file is queued for
-- deletion 2 minutes later so the one play can finish.
-- Returns jsonb {kind, body?, media_path?} or null.
-- ---------------------------------------------------------------------------
create function public.open_view_once(p_message uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_msg public.messages;
  v_payload private.once_payloads;
begin
  select * into v_msg from public.messages
  where id = p_message and mode = 'once' and sender <> v_uid and expires_at > now()
  for update;
  if not found or not public.in_live_match(v_msg.match_id) then return null; end if;
  select * into v_payload from private.once_payloads where message_id = p_message;
  -- Queue the delayed deletion first; the delete trigger's immediate entry then
  -- conflicts and is skipped.
  if v_payload.media_path is not null then
    insert into private.media_deletions (bucket, path, not_before)
    values ('voice', v_payload.media_path, now() + interval '2 minutes') on conflict do nothing;
  end if;
  delete from public.messages where id = p_message;  -- payload goes with it (cascade)
  return jsonb_build_object('kind', v_msg.kind, 'body', v_payload.body, 'media_path', v_payload.media_path);
end $$;
revoke execute on function public.open_view_once(uuid) from public, anon;
grant execute on function public.open_view_once(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The sweep (every 5 minutes, service role or pg_cron).
-- Expires overdue matches, deletes expired messages and every message in a
-- match that is no longer live, queues their files, and returns the files
-- that are now due for deletion from Storage.
-- ---------------------------------------------------------------------------
create function public.sweep_expired()
returns table (bucket text, path text)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.expire_overdue_matches();

  -- Delete triggers queue each voice file (24-hour and view-once alike).
  delete from public.messages msg
  using public.matches m
  where m.id = msg.match_id
    and (msg.expires_at <= now() or m.status <> 'active');

  return query
  select d.bucket, d.path from private.media_deletions d
  where d.not_before <= now()
  order by d.queued_at
  limit 500;
end $$;
revoke execute on function public.sweep_expired() from public, anon, authenticated;
grant execute on function public.sweep_expired() to service_role;

-- View-once payloads are deleted by cascade when their message goes, so queue
-- any voice file first.
create function private.queue_once_media()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.media_path is not null then
    insert into private.media_deletions (bucket, path) values ('voice', old.media_path) on conflict do nothing;
  end if;
  return old;
end $$;
create trigger once_payload_media_cleanup before delete on private.once_payloads
  for each row execute function private.queue_once_media();

-- Also queue a 24-hour voice note's file whenever its row is deleted for any
-- reason (account deletion, match removal), not only through the sweep.
create function private.queue_message_media()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.media_path is not null then
    insert into private.media_deletions (bucket, path) values ('voice', old.media_path) on conflict do nothing;
  end if;
  return old;
end $$;
create trigger message_media_cleanup before delete on public.messages
  for each row execute function private.queue_message_media();

-- ---------------------------------------------------------------------------
-- 7. Realtime and scheduling (only where the Supabase features exist)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages;
  end if;
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('lowkey-sweep', '*/5 * * * *', 'select count(*) from public.sweep_expired()');
  end if;
end $$;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
