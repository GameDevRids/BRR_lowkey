-- Turn testing mode OFF now. Test accounts are hidden and locked out at once;
-- delete them with test_accounts_delete.sql before launch.
update private.settings set open_signup_until = null;

select open_signup_until from private.settings;
