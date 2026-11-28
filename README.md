# lowkey

A dating PWA for verified students (18+) of three colleges. Next.js (App Router),
TypeScript, Tailwind 4 and Supabase (Mumbai). The full README, launch checklist and
legal drafts arrive in the hardening phase; this covers what exists so far.

## Status

| Phase | State |
|---|---|
| 1. Auth: college email OTP, 18+ check, consents | done |
| 2. Profiles | next |
| 3–7. Swiping, chat, voice, safety and admin, hardening | to do |

## Run locally

```powershell
npm install
copy .env.example .env.local   # then fill it in
npm run dev
```

```powershell
npm test          # database RLS tests (PGlite) and unit tests
npm run lint
npm run build
```

The database tests run on [PGlite](https://pglite.dev) (Postgres in WASM), so no
Docker is needed. `tests/db/supabase-stub.sql` recreates Supabase's roles and its
permissive default grants, then every migration runs on top, so the tests prove our
revokes and RLS policies work.

## Supabase setup (once per project)

Migrations are run by hand. Read each one first.

1. Create the project in **Mumbai (ap-south-1)**.
2. SQL editor: run `supabase/migrations/0001_auth_foundation.sql`, then `supabase/seed.sql`
   (fake `.test` colleges; replace with the real colleges and domains before launch).
3. **Authentication > Hooks > Before User Created**: Postgres function
   `public.hook_before_user_created`. This rejects sign-ups from outside the three
   colleges even when someone calls Supabase Auth directly.
4. **Authentication > Sign In / Providers**: email only. Turn off phone, anonymous
   sign-ins and every OAuth provider.
5. **Authentication > Email Templates > Magic Link**: send the code, not a link,
   e.g. `Your lowkey code is {{ .Token }}`. Set the OTP expiry to 10 minutes or less.
6. **Authentication > Rate Limits**: keep them tight. The app adds its own limits,
   but people can call Supabase Auth directly.
7. **Custom SMTP**: needed for real users (the built-in sender is for testing only).
8. **Data API > Exposed schemas**: `public` only. Never expose `private`.

## How access works

- Every table has RLS on. Supabase's default grants to `anon` and `authenticated`
  are revoked, so each grant in the migrations is deliberate.
- Private data (date of birth, account status, banned-email hashes, audit log,
  rate limits) lives in the `private` schema, which the Data API cannot reach.
- Users act only through `security definer` functions that check `auth.uid()`.
- The service-role key is used only for two server-only functions:
  `rate_limit_hit` and `signup_college`.
- Rate-limit keys are HMAC hashes, never raw emails or IPs. The email between the
  two sign-in steps sits in an httpOnly cookie, never in a URL.
- Every page renders per request with a fresh CSP nonce; responses are `no-store`.

## Age check

Date of birth is self-declared and checked on the server against today's date in
India. **Self-declared age is weak: anyone can type a false date.** An under-18
answer locks the account (the date is not stored) so it can't simply be retried.
A stronger option, DigiLocker "over 18" verification, is proposed for before launch.
