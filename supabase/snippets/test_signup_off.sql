-- Turn testing mode OFF now. Password sign-in stops, test accounts are hidden
-- and locked out at once; delete them with test_accounts_delete.sql.
update private.settings set test_signup_until = null;

select test_signup_until from private.settings;
