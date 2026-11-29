# Testing mode (open signup)

Lets any email address sign up for a limited time so friends can test lowkey
before launch. **Off by default.** It switches itself off at the end time.

| | Testing mode on | Testing mode off |
|---|---|---|
| Real college email | Works as normal | Works as normal |
| Any other email | Joins your chosen college as a **test account** | Refused |
| Existing test accounts | Use the app normally | Locked out and hidden at once |
| 18+ check, bans, reports, blocks, privacy rules | Unchanged | Unchanged |
| Codes per network (IP) per hour | 60 | 10 |
| `/join` | "Testing mode" label, wording for any email | Normal |

Test accounts can see and match with real college accounts while the mode is
on, and their cards say "verified student" like everyone else's. Only invite
people you trust, and delete test accounts before real students join.

## 1. Run the migration

Read `supabase/migrations/0007_open_signup.sql`, then run it in the Supabase
SQL editor (after 0001–0006).

## 2. Make sign-in codes reach any address (custom SMTP)

Supabase's built-in email only sends to members of your Supabase team, so
testers outside the team get no code. Use your own SMTP. A Gmail app password
is fine for testing (Gmail allows about 500 emails a day).

1. On the Google account you'll send from, turn on **2-Step Verification**
   (myaccount.google.com → Security).
2. Create an **app password**: myaccount.google.com/apppasswords → name it
   "lowkey Supabase" → copy the 16-character password. **Paste it only into
   Supabase. Never into chat, code, `.env` files or git.**
3. Supabase → **Authentication → Emails → SMTP Settings** → Enable custom SMTP:
   - Sender email: your Gmail address
   - Sender name: `lowkey`
   - Host: `smtp.gmail.com`
   - Port: `465`
   - Username: your Gmail address
   - Password: the app password
4. Supabase → **Authentication → Rate Limits**: set "emails sent per hour" to
   what testing needs (for example 30–60).
5. Check the **Magic Link** template still sends `{{ .Token }}` (the 6-digit code).
6. Test: sign up with an address outside your Supabase team, such as a friend's
   or a second personal address. If nothing arrives, check spam, then
   Supabase → Logs → Auth for the SMTP error.

When testing ends, switch to a proper provider (SES, Resend) before launch and
delete the app password at myaccount.google.com/apppasswords.

## 3. Turn testing mode on (7 days)

Run `supabase/snippets/open_signup_on.sql`:

```sql
update private.settings
   set open_signup_until = now() + interval '7 days',
       test_college_id = 1;
```

`test_college_id` is the college test accounts join (1, 2 or 3). It ends by
itself after 7 days; run the same SQL again to extend it.

## 4. Turn it off early

Run `supabase/snippets/open_signup_off.sql`:

```sql
update private.settings set open_signup_until = null;
```

## 5. Before launch: delete every test account

1. Preview (changes nothing): `supabase/snippets/test_accounts_preview.sql`.
   It lists each test account's email, status, photo, message, match and report counts.
2. Delete: `supabase/snippets/test_accounts_delete.sql`. In one transaction it
   queues their photo, voice and evidence files, deletes reports, complaints and
   feedback involving them, then deletes the accounts. That cascades to profiles,
   photos, swipes, matches, messages, calls, consents and blocks. Real college
   accounts are not touched.
3. Remove the files from Storage: call `GET /api/cron/sweep` with
   `Authorization: Bearer <CRON_SECRET>` (or wait for the scheduler). SQL can't
   delete Storage files itself.
4. Re-run the preview: it should return no rows.

The audit log keeps its entries for these accounts (ids only, no personal
data); it is append-only by design.
