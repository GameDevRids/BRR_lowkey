# Testing mode (email + password)

Lets anyone create an account with an email and password for a limited time,
so friends can test lowkey before launch. No codes and no emails are sent.
**Off by default.** It switches itself off at the end time.

| | Testing mode on | Testing mode off |
|---|---|---|
| `/join` | "Testing mode" label; **Create account** and **Sign in** with email + password | College-email code flow, as normal |
| Who can create an account | Any email (non-college emails join your chosen college) | Only the three colleges' emails, by code |
| Accounts made with a password | Always **test accounts**, even with a college email | Locked out and hidden at once |
| 18+ check, bans, reports, blocks, privacy rules, rate limits | Unchanged | Unchanged |

- Accounts are created on the server with the Supabase admin API
  (`email_confirm: true`), so nothing is emailed. Creating an account never
  changes an existing one: an email that already exists is told to sign in.
- Sign-in never works with an email alone, and every credential problem gets
  the same "Wrong email or password." message. Server problems get their own.
- Test accounts can see and match with real college accounts while the mode is
  on, and their cards say "verified student". Only invite people you trust, and
  delete test accounts before real students join.

## 1. Run the migration

Run, in order, after reading each: `0008_open_signup.sql` (if not yet run) and
`0009_test_signup.sql`. 0009 renames the setting to `test_signup_until`.

## 2. Check Supabase allows password sign-in

Supabase → **Authentication → Sign In / Providers → Email**: enabled (it is by
default). Set **Minimum password length** to 8. Nothing else to change: the
server confirms emails itself, so "Confirm email" can stay on for the normal
flow.

## 3. Turn testing mode on (7 days)

Run `supabase/snippets/test_signup_on.sql`:

```sql
update private.settings
   set test_signup_until = now() + interval '7 days',
       test_college_id = 1;
```

`test_college_id` is the college non-college emails join (1, 2 or 3). It ends
by itself after 7 days; run the same SQL again to extend it.

## 4. Turn it off early

Run `supabase/snippets/test_signup_off.sql`:

```sql
update private.settings set test_signup_until = null;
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

## Two test accounts that can see and chat with each other

Use two browsers (or one normal and one private window) so each stays signed in.

| | Account A | Account B |
|---|---|---|
| Email (any, not checked) | `a.tester@example.com` | `b.tester@example.com` |
| I am | Woman | Man |
| Show me | Men | Women |

1. In window A, open `/join` → **Create account** → email + 8-character
   password. Enter a date of birth 18+ years ago, turn on both switches, then add
   a nickname, the gender and "show me" above, and one photo.
2. Do the same for B in window B.
3. Both are in the same test college. Leave **Hide people from my own college**
   off (Safety), or they won't see each other.
4. In each window, like the other person's card. The second like shows
   "It's a match".
5. A woman–man match means A (the woman) sends the first message, within 24
   hours. Open **Chats** in A, send a message, then reply from B.
6. Calls appear once both have chatted, if LiveKit is configured.

If a card doesn't appear: check both finished onboarding and have a photo,
neither is paused, and each one's "show me" includes the other's gender.
