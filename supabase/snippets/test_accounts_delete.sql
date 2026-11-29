-- Delete every test account with its photos, chats, matches, calls and reports.
-- Run test_accounts_preview.sql first. Real college accounts are not touched.
-- Afterwards, call GET /api/cron/sweep (or wait for the scheduler) to remove
-- the queued files from Storage; SQL can't delete Storage files itself.
begin;

create temporary table doomed on commit drop as
  select user_id from private.accounts where is_test;

-- Queue their files. Voice notes are queued by the message delete trigger.
insert into private.media_deletions (bucket, path)
  select 'photos', p.path from public.photos p join doomed d using (user_id)
on conflict do nothing;
insert into private.media_deletions (bucket, path)
  select 'evidence', unnest(e.files)
  from private.report_evidence e join private.reports r on r.id = e.report_id
  where r.reporter in (select user_id from doomed) or r.reported in (select user_id from doomed)
on conflict do nothing;

-- Test reports and complaints are test data too.
delete from private.reports
 where reporter in (select user_id from doomed) or reported in (select user_id from doomed);
delete from private.grievances where user_id in (select user_id from doomed);
delete from private.feedback where user_id in (select user_id from doomed);

-- Cascades to accounts, profiles, photos, swipes, matches, messages, calls, consents, blocks.
delete from auth.users where id in (select user_id from doomed);

select count(*) as test_accounts_left from private.accounts where is_test;
commit;
