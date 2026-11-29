-- Preview every test account and what deleting it will remove. Changes nothing.
select u.email,
       a.status,
       a.created_at,
       (select count(*) from public.photos p where p.user_id = a.user_id)   as photos,
       (select count(*) from public.messages m where m.sender = a.user_id)  as messages_sent,
       (select count(*) from public.matches m where a.user_id in (m.user_a, m.user_b)) as matches,
       (select count(*) from private.reports r where a.user_id in (r.reporter, r.reported)) as reports
from private.accounts a
join auth.users u on u.id = a.user_id
where a.is_test
order by a.created_at;
