-- Fake seed data only. The .test domains are reserved and can never receive mail.
-- Replace with the real colleges and domains before launch (see LAUNCH_CHECKLIST.md).
insert into public.colleges (id, name, short_name) values
  (1, 'Northfield College', 'Northfield'),
  (2, 'Riverside Institute', 'Riverside'),
  (3, 'Hillcrest University', 'Hillcrest')
on conflict (id) do nothing;

insert into private.college_domains (domain, college_id) values
  ('northfield.test', 1),
  ('students.northfield.test', 1),
  ('riverside.test', 2),
  ('hillcrest.test', 3)
on conflict (domain) do nothing;
