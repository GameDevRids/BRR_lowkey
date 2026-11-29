-- Turn testing mode ON for 7 days: email + password sign-up for any email.
-- It switches itself off when the time passes. Non-college emails join
-- college 1 (change test_college_id to 2 or 3 if you prefer).
update private.settings
   set test_signup_until = now() + interval '7 days',
       test_college_id = 1;

select test_signup_until, test_college_id from private.settings;
