-- lowkey 0006: safety, reports, grievances, admin, export and deletion
--
-- Report evidence and complaint records are legally required records. They are
-- kept apart from chat (which still disappears on schedule), survive account
-- deletion as snapshots, and are deleted on a documented schedule (see
-- private.retention and docs/RETENTION.md). All admin functions need a staff
-- role AND a two-factor (aal2) session, and every admin action is audited.

-- ---------------------------------------------------------------------------
-- 1. Settings: response deadlines and retention (in one place, for the lawyer)
-- ---------------------------------------------------------------------------
create table private.deadlines (
  category text primary key,
  ack_hours integer not null,
  resolve_hours integer not null,
  urgent boolean not null default false,
  note text not null
);
insert into private.deadlines values
  ('ncii',        2,   2, true,  'IT Rules (as amended 2026): act on intimate, nude or morphed images within 2 hours of a complaint. VERIFY.'),
  ('govt_order',  3,   3, true,  'IT Rules (as amended 2026): act on a government order within 3 hours. VERIFY.'),
  ('court_order', 3,   3, true,  'IT Rules (as amended 2026): act on a court order within 3 hours. VERIFY.'),
  ('underage',    2,  24, true,  'Internal: possible minor on the platform.'),
  ('content',    24, 360, false, 'IT Rules grievance: acknowledge in 24 hours, resolve in 15 days. VERIFY current periods.'),
  ('account',    24, 360, false, 'As above.'),
  ('data_rights',24, 360, false, 'DPDP rights request. VERIFY the period in the DPDP Rules.'),
  ('other',      24, 360, false, 'As above.'),
  ('report',     24,  72, false, 'Internal: user report review target.');

create table private.retention (
  record text primary key,
  keep text not null,
  days integer,
  basis text not null
);
insert into private.retention values
  ('report_evidence', '180 days after the report is closed', 180, 'IT Rules 3(1)(g) preservation; VERIFY with lawyer'),
  ('grievance',       '3 years after it is closed',        1095, 'Limitation period for disputes; VERIFY with lawyer'),
  ('feedback',        '1 year',                             365, 'Product improvement; no legal need to keep longer'),
  ('audit_log',       'At least 1 year (no automatic deletion yet)', null, 'DPDP Rules processing logs; VERIFY'),
  ('call_metadata',   '30 days',                             30, 'Abuse handling only'),
  ('messages',        '24 hours or one view',               null, 'Product promise; backups may hold copies for their window');

-- ---------------------------------------------------------------------------
-- 2. Staff, two-factor and the helpers every admin function uses
-- Staff roles are granted only by the project owner in SQL, never in the app:
--   insert into private.staff (user_id, role) values ('<uuid>', 'admin');
-- ---------------------------------------------------------------------------
create type private.staff_role as enum ('admin', 'moderator', 'grievance_officer');
create table private.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role private.staff_role not null,
  added_at timestamptz not null default now()
);

-- The caller's staff role, only when their session passed two-factor (aal2).
create function private.staff_role()
returns private.staff_role language sql stable security definer set search_path = '' as $$
  select s.role from private.staff s
  where s.user_id = auth.uid() and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

create function private.require_staff(p_roles private.staff_role[])
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_role private.staff_role := private.staff_role();
begin
  if v_role is null or not (v_role = any (p_roles) or v_role = 'admin') then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

-- Is the caller staff at all (any role)? Lets the app show the admin link and
-- ask for two-factor. Says nothing about anyone else.
create function public.my_staff_role()
returns text language sql stable security definer set search_path = '' as $$
  select role::text from private.staff where user_id = auth.uid()
$$;
revoke execute on function public.my_staff_role() from public, anon;
grant execute on function public.my_staff_role() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Safety hold (hides a profile from the deck while an intimate-image report
-- is reviewed) and the updated visibility rule.
-- ---------------------------------------------------------------------------
alter table public.profiles add column safety_hold boolean not null default false;

create or replace function private.can_see(p_viewer uuid, p_target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_viewer <> p_target
     and private.is_member(p_viewer)
     and private.is_member(p_target)
     and not private.is_blocked_either_way(p_viewer, p_target)
     and exists (
       select 1 from public.profiles v, public.profiles t
       where v.user_id = p_viewer and t.user_id = p_target
         and not v.paused and not t.paused
         and not t.safety_hold
         and t.gender = any (v.show_me)
         and v.gender = any (t.show_me)
         and not ((v.hide_own_college or t.hide_own_college) and v.college_id = t.college_id)
     )
$$;

-- ---------------------------------------------------------------------------
-- 4. Visibility switches: pause, and hide from my own college
-- ---------------------------------------------------------------------------
create function public.set_visibility(p_paused boolean, p_hide_own_college boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not private.user_rate_limit('visibility', 60, 3600) then return false; end if;
  update public.profiles
     set paused = coalesce(p_paused, paused),
         hide_own_college = coalesce(p_hide_own_college, hide_own_college),
         updated_at = now()
   where user_id = auth.uid();
  return found;
end $$;
revoke execute on function public.set_visibility(boolean, boolean) from public, anon;
grant execute on function public.set_visibility(boolean, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Block and unmatch. Blocking ends any match and any live call between the
-- two people. Returns the call ids the server must close in LiveKit.
-- ---------------------------------------------------------------------------
create function private.end_relationship(p_a uuid, p_b uuid)
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  v_calls uuid[];
begin
  update public.matches set status = 'unmatched', ended_at = now()
   where user_a = least(p_a, p_b) and user_b = greatest(p_a, p_b) and status = 'active';
  with ended as (
    update public.calls set status = 'ended', ended_at = now()
     where status in ('ringing', 'active')
       and ((caller = p_a and callee = p_b) or (caller = p_b and callee = p_a))
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_calls from ended;
  return v_calls;
end $$;

-- Has the caller had any contact with this person (deck, swipe or match)?
-- Stops blocking or reporting from being used to probe arbitrary ids.
create function private.has_contact(p_me uuid, p_other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_me <> p_other and (
    private.can_see(p_me, p_other)
    or exists (select 1 from public.swipes where swiper = p_me and target = p_other)
    or exists (select 1 from public.matches where user_a = least(p_me, p_other) and user_b = greatest(p_me, p_other))
    or exists (select 1 from public.blocks where blocker = p_me and blocked = p_other)
  )
$$;

create function public.block_user(p_target uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if not private.user_rate_limit('block', 50, 86400) then return jsonb_build_object('result', 'rate_limited'); end if;
  if p_target is null or not private.has_contact(v_uid, p_target) then
    return jsonb_build_object('result', 'ok', 'calls', '[]'::jsonb);  -- same answer: no probing
  end if;
  insert into public.blocks (blocker, blocked) values (v_uid, p_target) on conflict do nothing;
  return jsonb_build_object('result', 'ok', 'calls', to_jsonb(private.end_relationship(v_uid, p_target)));
end $$;
revoke execute on function public.block_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;

create function public.unmatch(p_match uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m public.matches;
begin
  select * into m from public.matches where id = p_match and auth.uid() in (user_a, user_b);
  if not found then return jsonb_build_object('result', 'gone'); end if;
  return jsonb_build_object('result', 'ok', 'calls', to_jsonb(private.end_relationship(m.user_a, m.user_b)));
end $$;
revoke execute on function public.unmatch(uuid) from public, anon;
grant execute on function public.unmatch(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Reports (and their evidence). Reporting also blocks. The reported person
-- is never told who reported them; nobody but staff can read reports.
-- ---------------------------------------------------------------------------
create type public.report_reason as enum ('harassment', 'fake_profile', 'shared_content', 'intimate_image', 'underage', 'spam', 'other');
create type public.case_status as enum ('open', 'in_review', 'actioned', 'dismissed');

create table private.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid references auth.users(id) on delete set null,
  reported uuid references auth.users(id) on delete set null,
  reported_ref text not null,  -- stable reference that survives the reported account's deletion
  reason public.report_reason not null,
  details text not null default '' check (char_length(details) <= 1000),
  category text not null references private.deadlines(category),
  status public.case_status not null default 'open',
  created_at timestamptz not null default now(),
  due_at timestamptz not null,
  assigned_to uuid references auth.users(id) on delete set null,
  resolution text check (char_length(resolution) <= 2000),
  closed_at timestamptz,
  retain_until timestamptz
);
create index reports_queue_idx on private.reports (status, due_at);

-- A frozen copy of what the reporter could see at the time: the reported
-- profile and the remaining conversation. Kept even after chats disappear or
-- accounts are deleted, until retain_until.
create table private.report_evidence (
  report_id uuid primary key references private.reports(id) on delete cascade,
  snapshot jsonb not null,
  files text[] not null default '{}'  -- paths in the private 'evidence' bucket
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 5242880, array['image/webp', 'audio/webm', 'audio/ogg', 'audio/mp4'])
on conflict (id) do update set public = false;

-- Returns jsonb {result, report_id?, calls?, copy?}. `copy` lists files the
-- server must copy into the evidence bucket (bucket, path).
create function public.report_user(p_target uuid, p_reason public.report_reason, p_details text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_cat text;
  v_id uuid;
  v_match uuid;
  v_snapshot jsonb;
  v_copy jsonb;
  v_calls uuid[];
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_reason is null then return jsonb_build_object('result', 'bad_reason'); end if;
  if char_length(coalesce(p_details, '')) > 1000 then return jsonb_build_object('result', 'bad_details'); end if;
  if not private.user_rate_limit('report', 10, 86400) then return jsonb_build_object('result', 'rate_limited'); end if;
  if p_target is null or not private.has_contact(v_uid, p_target) then return jsonb_build_object('result', 'not_found'); end if;

  v_cat := case p_reason when 'intimate_image' then 'ncii' when 'underage' then 'underage' else 'report' end;
  select id into v_match from public.matches where user_a = least(v_uid, p_target) and user_b = greatest(v_uid, p_target);

  select jsonb_build_object(
    'captured_at', now(),
    'profile', (select jsonb_build_object('nickname', p.nickname, 'bio', p.bio, 'interests', p.interests,
                                          'gender', p.gender, 'college_id', p.college_id)
                from public.profiles p where p.user_id = p_target),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'from', case when msg.sender = v_uid then 'reporter' else 'reported' end,
               'kind', msg.kind, 'mode', msg.mode,
               'body', coalesce(msg.body, op.body),
               'media', coalesce(msg.media_path, op.media_path) is not null,
               'sent_at', msg.created_at) order by msg.created_at)
      from public.messages msg left join private.once_payloads op on op.message_id = msg.id
      where msg.match_id = v_match), '[]'::jsonb)
  ) into v_snapshot;

  select coalesce(jsonb_agg(f), '[]'::jsonb) into v_copy from (
    select jsonb_build_object('bucket', 'photos', 'path', ph.path) as f
      from public.photos ph where ph.user_id = p_target
    union all
    select jsonb_build_object('bucket', 'voice', 'path', coalesce(msg.media_path, op.media_path))
      from public.messages msg left join private.once_payloads op on op.message_id = msg.id
     where msg.match_id = v_match and msg.sender = p_target and coalesce(msg.media_path, op.media_path) is not null
  ) s;

  insert into private.reports (reporter, reported, reported_ref, reason, details, category, due_at)
  select v_uid, p_target, 'U-' || left(encode(sha256(convert_to(p_target::text, 'UTF8')), 'hex'), 12),
         p_reason, trim(private.clean_multiline(p_details)), v_cat,
         now() + make_interval(hours => d.resolve_hours)
  from private.deadlines d where d.category = v_cat
  returning id into v_id;
  insert into private.report_evidence (report_id, snapshot) values (v_id, v_snapshot);

  -- Intimate-image reports hide the reported profile until a moderator reviews it.
  if p_reason = 'intimate_image' then
    update public.profiles set safety_hold = true where user_id = p_target;
  end if;

  insert into public.blocks (blocker, blocked) values (v_uid, p_target) on conflict do nothing;
  v_calls := private.end_relationship(v_uid, p_target);
  perform private.audit(v_uid, 'report.created', v_id, jsonb_build_object('category', v_cat));
  return jsonb_build_object('result', 'ok', 'report_id', v_id, 'calls', to_jsonb(v_calls), 'copy', v_copy);
end $$;
revoke execute on function public.report_user(uuid, public.report_reason, text) from public, anon;
grant execute on function public.report_user(uuid, public.report_reason, text) to authenticated;

-- Server-only: records a file copied into the evidence bucket.
create function public.add_evidence_file(p_report uuid, p_path text)
returns void language sql security definer set search_path = '' as $$
  update private.report_evidence set files = array_append(files, p_path)
  where report_id = p_report and p_path like p_report::text || '/%'
$$;
revoke execute on function public.add_evidence_file(uuid, text) from public, anon, authenticated;
grant execute on function public.add_evidence_file(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Grievances (IT Rules complaints, DPDP requests, government and court orders)
-- Anyone can file one, signed in or not. The complainant gets a ticket number
-- and a private tracking code; only its hash is stored.
-- ---------------------------------------------------------------------------
create sequence private.grievance_seq;
create table private.grievances (
  id uuid primary key default gen_random_uuid(),
  ticket text not null unique,
  tracking_hash text not null unique,
  source text not null check (source in ('user', 'public', 'government', 'court')),
  category text not null references private.deadlines(category),
  user_id uuid references auth.users(id) on delete set null,
  contact text check (char_length(contact) <= 254),     -- reply address for non-users; staff-only
  reference text check (char_length(reference) <= 200), -- order number for government/court orders
  description text not null check (char_length(description) between 1 and 4000),
  status public.case_status not null default 'open',
  received_at timestamptz not null default now(),
  ack_due timestamptz not null,
  resolve_due timestamptz not null,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  outcome text check (char_length(outcome) <= 4000),
  retain_until timestamptz
);
create index grievances_queue_idx on private.grievances (status, resolve_due);

create function private.new_grievance(p_source text, p_category text, p_user uuid, p_contact text,
                                      p_reference text, p_description text, p_received timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '');
  v_ticket text := 'LK-' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY') || '-' || lpad(nextval('private.grievance_seq')::text, 6, '0');
  v_d private.deadlines;
  v_received timestamptz := coalesce(p_received, now());
begin
  select * into v_d from private.deadlines where category = p_category;
  if not found then return jsonb_build_object('result', 'bad_category'); end if;
  insert into private.grievances (ticket, tracking_hash, source, category, user_id, contact, reference, description,
                                  received_at, ack_due, resolve_due)
  values (v_ticket, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), p_source, p_category, p_user,
          nullif(trim(p_contact), ''), nullif(trim(p_reference), ''), trim(private.clean_multiline(p_description)),
          v_received, v_received + make_interval(hours => v_d.ack_hours), v_received + make_interval(hours => v_d.resolve_hours));
  return jsonb_build_object('result', 'ok', 'ticket', v_ticket, 'tracking_code', v_token);
end $$;

-- Signed-in users. Codes: ok, bad_category, bad_description, rate_limited.
create function public.file_grievance(p_category text, p_description text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if p_category not in ('ncii', 'content', 'account', 'data_rights', 'other') then return jsonb_build_object('result', 'bad_category'); end if;
  if char_length(trim(coalesce(p_description, ''))) not between 10 and 4000 then return jsonb_build_object('result', 'bad_description'); end if;
  if not private.user_rate_limit('grievance', 5, 86400) then return jsonb_build_object('result', 'rate_limited'); end if;
  return private.new_grievance('user', p_category, auth.uid(), null, null, p_description, null);
end $$;
revoke execute on function public.file_grievance(text, text) from public, anon;
grant execute on function public.file_grievance(text, text) to authenticated;

-- Server-only, for the public form (the server rate limits by IP first).
create function public.file_public_grievance(p_category text, p_contact text, p_description text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_category not in ('ncii', 'content', 'account', 'data_rights', 'other') then return jsonb_build_object('result', 'bad_category'); end if;
  if char_length(trim(coalesce(p_description, ''))) not between 10 and 4000 then return jsonb_build_object('result', 'bad_description'); end if;
  if coalesce(p_contact, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(p_contact) > 254 then
    return jsonb_build_object('result', 'bad_contact');
  end if;
  return private.new_grievance('public', p_category, null, p_contact, null, p_description, null);
end $$;
revoke execute on function public.file_public_grievance(text, text, text) from public, anon, authenticated;
grant execute on function public.file_public_grievance(text, text, text) to service_role;

-- Anyone with the ticket and tracking code can see its status (not its content).
create function public.grievance_status(p_ticket text, p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ticket', g.ticket, 'status', g.status, 'received_at', g.received_at,
                            'acknowledged', g.acknowledged_at is not null, 'resolve_due', g.resolve_due,
                            'resolved_at', g.resolved_at, 'outcome', g.outcome)
  from private.grievances g
  where g.ticket = upper(trim(p_ticket))
    and g.tracking_hash = encode(sha256(convert_to(trim(coalesce(p_code, '')), 'UTF8')), 'hex')
$$;
revoke execute on function public.grievance_status(text, text) from public, anon, authenticated;
grant execute on function public.grievance_status(text, text) to service_role;

-- A signed-in user's own grievances.
create function public.my_grievances()
returns table (ticket text, category text, status text, received_at timestamptz, resolve_due timestamptz, resolved_at timestamptz, outcome text)
language sql stable security definer set search_path = '' as $$
  select ticket, category, status::text, received_at, resolve_due, resolved_at, outcome
  from private.grievances where user_id = auth.uid() order by received_at desc
$$;
revoke execute on function public.my_grievances() from public, anon;
grant execute on function public.my_grievances() to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Feedback
-- ---------------------------------------------------------------------------
create table private.feedback (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create function public.send_feedback(p_body text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_body text := trim(private.clean_multiline(p_body));
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if char_length(v_body) not between 1 and 2000 then return 'bad_body'; end if;
  if not private.user_rate_limit('feedback', 10, 86400) then return 'rate_limited'; end if;
  insert into private.feedback (user_id, body) values (auth.uid(), v_body);
  return 'ok';
end $$;
revoke execute on function public.send_feedback(text) from public, anon;
grant execute on function public.send_feedback(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Data export (DPDP access right): everything we hold about the caller.
-- Other people's personal data is left out (their messages, who liked you).
-- ---------------------------------------------------------------------------
create function public.my_data_export()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('email', u.email, 'date_of_birth', a.dob, 'college', c.name,
                                          'status', a.status, 'joined_at', a.created_at, 'age_check', a.age_method)
                from private.accounts a join auth.users u on u.id = a.user_id join public.colleges c on c.id = a.college_id
                where a.user_id = v_uid),
    'profile', (select to_jsonb(p) - 'user_id' - 'safety_hold' from public.profiles p where p.user_id = v_uid),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('position', position, 'width', width, 'height', height, 'added_at', created_at) order by position), '[]')
               from public.photos where user_id = v_uid),
    'consents', (select coalesce(jsonb_agg(jsonb_build_object('purpose', purpose, 'notice_version', notice_version,
                                                              'granted_at', granted_at, 'withdrawn_at', withdrawn_at)), '[]')
                 from public.consents where user_id = v_uid),
    'swipes', jsonb_build_object(
      'likes_given', (select count(*) from public.swipes where swiper = v_uid and liked),
      'passes_given', (select count(*) from public.swipes where swiper = v_uid and not liked)),
    'matches', (select coalesce(jsonb_agg(jsonb_build_object('matched_at', m.created_at, 'status', m.status, 'ended_at', m.ended_at)), '[]')
                from public.matches m where v_uid in (m.user_a, m.user_b)),
    'messages_you_sent_still_stored', (select coalesce(jsonb_agg(jsonb_build_object('sent_at', created_at, 'kind', kind, 'mode', mode,
                                                                                   'text', body, 'expires_at', expires_at) order by created_at), '[]')
                                       from public.messages where sender = v_uid),
    'calls', (select coalesce(jsonb_agg(jsonb_build_object('started_at', started_at, 'status', status, 'you_called', caller = v_uid)), '[]')
              from public.calls where v_uid in (caller, callee)),
    'blocks_you_made', (select count(*) from public.blocks where blocker = v_uid),
    'reports_you_made', (select coalesce(jsonb_agg(jsonb_build_object('reason', reason, 'status', status, 'filed_at', created_at)), '[]')
                         from private.reports where reporter = v_uid),
    'grievances', (select coalesce(jsonb_agg(jsonb_build_object('ticket', ticket, 'category', category, 'status', status, 'filed_at', received_at)), '[]')
                   from private.grievances where user_id = v_uid),
    'feedback', (select coalesce(jsonb_agg(jsonb_build_object('text', body, 'sent_at', created_at)), '[]')
                 from private.feedback where user_id = v_uid),
    'not_included', jsonb_build_array(
      'Messages other people sent you (their personal data)',
      'Who liked or passed on you',
      'Reports made about you (kept by our safety team; ask the grievance officer)')
  );
end $$;
revoke execute on function public.my_data_export() from public, anon;
grant execute on function public.my_data_export() to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Account deletion (DPDP erasure). Step 1 (here): withdraw consents, record
-- it, queue every file. Step 2 (server, service role): delete the auth user,
-- which cascades to the profile, photos, swipes, matches, messages and calls.
-- Reports and grievances keep their snapshot with the user link set to null.
-- ---------------------------------------------------------------------------
create function public.prepare_account_deletion()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  update public.consents set withdrawn_at = now() where user_id = v_uid and withdrawn_at is null;
  update private.accounts set status = 'deleted' where user_id = v_uid and status <> 'banned';
  insert into private.media_deletions (bucket, path)
    select 'photos', path from public.photos where user_id = v_uid
  on conflict do nothing;
  -- Live calls end now; messages and their files go with the cascade.
  perform private.end_relationship(v_uid, other)
    from (select case when user_a = v_uid then user_b else user_a end as other
          from public.matches where v_uid in (user_a, user_b)) s;
  perform private.audit(v_uid, 'account.deletion_requested', v_uid);
  return jsonb_build_object('result', 'ok');
end $$;
revoke execute on function public.prepare_account_deletion() from public, anon;
grant execute on function public.prepare_account_deletion() to authenticated;

-- ---------------------------------------------------------------------------
-- 11. Admin functions (staff + two-factor; every call audited)
-- ---------------------------------------------------------------------------
-- The combined work queue: open reports and grievances, soonest deadline first.
create function public.admin_queue()
returns table (kind text, id uuid, ref text, category text, urgent boolean, status text, due_at timestamptz, created_at timestamptz, summary text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_staff(array['moderator', 'grievance_officer']::private.staff_role[]);
  return query
    select 'report', r.id, r.reported_ref, r.category, d.urgent, r.status::text, r.due_at, r.created_at,
           r.reason::text || coalesce(': ' || left(r.details, 120), '')
    from private.reports r join private.deadlines d on d.category = r.category
    where r.status in ('open', 'in_review')
    union all
    select 'grievance', g.id, g.ticket, g.category, d.urgent, g.status::text,
           case when g.acknowledged_at is null then least(g.ack_due, g.resolve_due) else g.resolve_due end,
           g.received_at, left(g.description, 120)
    from private.grievances g join private.deadlines d on d.category = g.category
    where g.status in ('open', 'in_review')
    order by 7;
end $$;
revoke execute on function public.admin_queue() from public, anon;
grant execute on function public.admin_queue() to authenticated;

-- One report with its evidence. Viewing evidence is itself audited.
create function public.admin_report(p_report uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := private.require_staff(array['moderator']::private.staff_role[]);
  v jsonb;
begin
  select jsonb_build_object('id', r.id, 'reason', r.reason, 'details', r.details, 'category', r.category,
           'status', r.status, 'created_at', r.created_at, 'due_at', r.due_at, 'resolution', r.resolution,
           'reported_ref', r.reported_ref, 'reported_user', r.reported,
           'reported_status', (select status from private.accounts where user_id = r.reported),
           'snapshot', e.snapshot, 'files', e.files)
    into v
  from private.reports r left join private.report_evidence e on e.report_id = r.id
  where r.id = p_report;
  if v is not null then perform private.audit(v_staff, 'report.viewed', p_report); end if;
  return v;
end $$;
revoke execute on function public.admin_report(uuid) from public, anon;
grant execute on function public.admin_report(uuid) to authenticated;

-- Close or update a report. Dismissing an intimate-image report lifts the hold.
create function public.admin_update_report(p_report uuid, p_status public.case_status, p_resolution text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := private.require_staff(array['moderator']::private.staff_role[]);
  r private.reports;
begin
  update private.reports set
    status = p_status,
    resolution = coalesce(nullif(trim(p_resolution), ''), resolution),
    assigned_to = v_staff,
    closed_at = case when p_status in ('actioned', 'dismissed') then now() end,
    retain_until = case when p_status in ('actioned', 'dismissed')
                        then now() + make_interval(days => (select days from private.retention where record = 'report_evidence')) end
  where id = p_report returning * into r;
  if not found then return false; end if;
  if r.reason = 'intimate_image' and p_status = 'dismissed' and r.reported is not null
     and not exists (select 1 from private.reports o where o.reported = r.reported and o.reason = 'intimate_image'
                     and o.status in ('open', 'in_review')) then
    update public.profiles set safety_hold = false where user_id = r.reported;
  end if;
  perform private.audit(v_staff, 'report.' || p_status::text, p_report);
  return true;
end $$;
revoke execute on function public.admin_update_report(uuid, public.case_status, text) from public, anon;
grant execute on function public.admin_update_report(uuid, public.case_status, text) to authenticated;

-- Ban a user: lock the account, remember the email hash, end their matches and
-- calls, hide their profile. Returns the call ids for the server to close; the
-- server also bans the auth user so their sessions stop working.
create function public.admin_ban_user(p_user uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := private.require_staff(array['moderator']::private.staff_role[]);
  v_calls uuid[] := '{}';
  v_other uuid;
begin
  if p_user is null or char_length(trim(coalesce(p_reason, ''))) < 3 then return jsonb_build_object('result', 'bad_input'); end if;
  if exists (select 1 from private.staff where user_id = p_user) then return jsonb_build_object('result', 'is_staff'); end if;
  update private.accounts set status = 'banned' where user_id = p_user;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  insert into private.ban_hashes (email_hash)
    select private.email_hash(email) from auth.users where id = p_user and email is not null
  on conflict do nothing;
  for v_other in select case when user_a = p_user then user_b else user_a end from public.matches where p_user in (user_a, user_b) loop
    v_calls := v_calls || private.end_relationship(p_user, v_other);
  end loop;
  perform private.audit(v_staff, 'user.banned', p_user, jsonb_build_object('reason', left(trim(p_reason), 200)));
  return jsonb_build_object('result', 'ok', 'calls', to_jsonb(v_calls));
end $$;
revoke execute on function public.admin_ban_user(uuid, text) from public, anon;
grant execute on function public.admin_ban_user(uuid, text) to authenticated;

-- Unlock an age-locked account after checking age another way.
create function public.admin_unlock_age(p_user uuid, p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := private.require_staff(array['grievance_officer']::private.staff_role[]);
begin
  update private.accounts set status = 'pending' where user_id = p_user and status = 'age_locked';
  if not found then return false; end if;
  perform private.audit(v_staff, 'user.age_unlocked', p_user, jsonb_build_object('note', left(coalesce(p_note, ''), 200)));
  return true;
end $$;
revoke execute on function public.admin_unlock_age(uuid, text) from public, anon;
grant execute on function public.admin_unlock_age(uuid, text) to authenticated;

create function public.admin_grievance(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := private.require_staff(array['grievance_officer']::private.staff_role[]);
  v jsonb;
begin
  select to_jsonb(g) - 'tracking_hash' into v from private.grievances g where g.id = p_id;
  if v is not null then perform private.audit(v_staff, 'grievance.viewed', p_id); end if;
  return v;
end $$;
revoke execute on function public.admin_grievance(uuid) from public, anon;
grant execute on function public.admin_grievance(uuid) to authenticated;

create function public.admin_update_grievance(p_id uuid, p_status public.case_status, p_outcome text, p_acknowledge boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := private.require_staff(array['grievance_officer']::private.staff_role[]);
begin
  update private.grievances set
    status = p_status,
    outcome = coalesce(nullif(trim(p_outcome), ''), outcome),
    acknowledged_at = case when p_acknowledge then coalesce(acknowledged_at, now()) else acknowledged_at end,
    resolved_at = case when p_status in ('actioned', 'dismissed') then coalesce(resolved_at, now()) end,
    retain_until = case when p_status in ('actioned', 'dismissed')
                        then now() + make_interval(days => (select days from private.retention where record = 'grievance')) end
  where id = p_id;
  if not found then return false; end if;
  perform private.audit(v_staff, 'grievance.' || p_status::text, p_id);
  return true;
end $$;
revoke execute on function public.admin_update_grievance(uuid, public.case_status, text, boolean) from public, anon;
grant execute on function public.admin_update_grievance(uuid, public.case_status, text, boolean) to authenticated;

-- Log a government or court takedown order (3-hour clock from receipt).
create function public.admin_log_order(p_source text, p_reference text, p_description text, p_received timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := private.require_staff(array['grievance_officer']::private.staff_role[]);
  v jsonb;
begin
  if p_source not in ('government', 'court') or char_length(trim(coalesce(p_reference, ''))) < 2
     or char_length(trim(coalesce(p_description, ''))) < 3 or p_received > now() + interval '5 minutes' then
    return jsonb_build_object('result', 'bad_input');
  end if;
  v := private.new_grievance(p_source, case p_source when 'government' then 'govt_order' else 'court_order' end,
                             null, null, p_reference, p_description, p_received);
  perform private.audit(v_staff, 'order.logged', null, jsonb_build_object('ticket', v ->> 'ticket'));
  return v - 'tracking_code';
end $$;
revoke execute on function public.admin_log_order(text, text, text, timestamptz) from public, anon;
grant execute on function public.admin_log_order(text, text, text, timestamptz) to authenticated;

create function public.admin_feedback(p_limit integer default 100)
returns table (id bigint, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_staff(array['moderator']::private.staff_role[]);
  return query select f.id, f.body, f.created_at from private.feedback f order by f.created_at desc limit least(p_limit, 500);
end $$;
revoke execute on function public.admin_feedback(integer) from public, anon;
grant execute on function public.admin_feedback(integer) to authenticated;

-- The audit log: admins only.
create function public.admin_audit_log(p_limit integer default 200)
returns table (id bigint, actor uuid, action text, target uuid, meta jsonb, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_staff(array['admin']::private.staff_role[]);
  return query select l.id, l.actor, l.action, l.target, l.meta, l.at from private.audit_log l order by l.id desc limit least(p_limit, 1000);
end $$;
revoke execute on function public.admin_audit_log(integer) from public, anon;
grant execute on function public.admin_audit_log(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 12. The sweep now also applies the retention schedule.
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

  -- Retention: evidence and closed cases past their keep-until date.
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
revoke all on all sequences in schema private from public, anon, authenticated;
