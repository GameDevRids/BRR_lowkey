# lowkey

A dating PWA for verified students (18+) of three colleges. Next.js 16 (App
Router), TypeScript, Tailwind 4, Supabase in Mumbai (Auth, Postgres, Realtime,
private Storage) and LiveKit for voice calls.

**Not launched.** Everything still unverified is in
[LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md). Legal texts are drafts for a lawyer.

## Documents

| | |
|---|---|
| [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md) | Everything to do and verify before real users |
| [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) | Threats, mitigations and residual risks |
| [docs/RETENTION.md](docs/RETENTION.md) | What is kept, for how long, and why (draft) |
| [docs/BREACH_RESPONSE.md](docs/BREACH_RESPONSE.md) | Breach runbook and notification clocks (draft) |
| [docs/TESTING_MODE.md](docs/TESTING_MODE.md) | Temporary open signup for testers, SMTP set-up, removing test accounts |
| [docs/AUDIT_2026-11.md](docs/AUDIT_2026-11.md) | November 2026 audit: fixes, open findings, feature plan |
| [docs/legal/](docs/legal) | Privacy notice, Terms, Community Rules (drafts, shown in the app at `/legal/*`) |

## What's built

| Phase | |
|---|---|
| 1. Auth | College-email OTP, domain allowlist hook, server-side 18+ check, separate consents |
| 2. Profiles | Nickname, photos (EXIF stripped), bio, interests, gender, who to show |
| 3. Swiping | Deck, college filter, likes and passes, matches, woman-first 24h rule |
| 4. Chat | Realtime text, voice notes, 24h and view-once, server cleanup, screenshot deterrents |
| 5. Calls | LiveKit voice calls, audio only, never recorded |
| 6. Safety and admin | Block, report with evidence, feedback, pause, hide, export, delete, grievances, admin console with two-factor and audit log |
| 7. Hardening | Error pages, icons, static-only service worker, grant audit tests, CI, legal drafts, breach plan, checklist |

Games: a "coming soon" screen only.

## Project layout

```
src/app/            pages and Server Actions (each action re-checks the session)
src/app/admin/      safety console (staff role + two-factor)
src/app/api/        cron sweep, LiveKit webhook, data export
src/components/     UI, call provider, report/block sheet
src/lib/            Supabase clients, images, audio, LiveKit, rate limits
src/proxy.ts        CSP nonce, session refresh, optimistic redirects
supabase/migrations 0001–0007, run in order
supabase/seed.sql   FAKE colleges (.test domains) only
tests/db/           RLS and function tests on PGlite + a Supabase stub
docs/               threat model, retention, breach plan, legal drafts
```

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
revokes and RLS policies work. `tests/db/grants.test.ts` audits the whole database:
RLS everywhere, nothing callable by `anon`, an exact allowlist of functions for
signed-in users, `search_path` pinned on every SECURITY DEFINER function, private
buckets and an append-only audit log.

GitHub Actions (`.github/workflows/ci.yml`) runs lint, tests, build and type
check on every push and pull request.

> **Windows note:** Smart App Control can block the test runner's native module
> (`rolldown-binding.win32-x64-msvc.node`). Then `npm test` fails locally with
> "An Application Control policy has blocked this file". Run the tests in CI or
> WSL instead; don't weaken the policy just for this.

To regenerate the PNG icons from `public/icon.svg`: `node scripts/icons.mjs`.

## Supabase setup (once per project)

Migrations are run by hand. Read each one first.

1. Create the project in **Mumbai (ap-south-1)**.
2. SQL editor: run each file in `supabase/migrations/` in order (0001 to 0008), then
   `supabase/seed.sql` (fake `.test` colleges; replace with the real colleges and
   domains before launch). 0002 creates the private `photos` Storage bucket,
   0004 the private `voice` bucket. Enable the `pg_cron` extension before 0004
   so it can schedule the sweep (or schedule it yourself afterwards).
3. **Authentication > Hooks > Before User Created**: Postgres function
   `public.hook_before_user_created`. This rejects sign-ups from outside the three
   colleges even when someone calls Supabase Auth directly.
4. **Authentication > Sign In / Providers**: email only. Turn off phone, anonymous
   sign-ins and every OAuth provider.
5. **Authentication > Email Templates > Magic Link**: send the code, not a link,
   e.g. `Your lowkey code is {{ .Token }}`. Set the OTP expiry to 10 minutes or less.
   **Email OTP length must be 6 digits** (Authentication > Sign In / Providers >
   Email > Email OTP Length): the sign-in form only accepts exactly 6 digits, so
   any other length locks everyone out.
6. **Authentication > Rate Limits**: keep them tight. The app adds its own limits,
   but people can call Supabase Auth directly.
7. **Custom SMTP**: needed for real users (the built-in sender is for testing only).
8. **Data API > Exposed schemas**: `public` only. Never expose `private`.
9. **Realtime**: 0004 adds `messages` to the `supabase_realtime` publication.
   Leave "Allow public access" off for Realtime channels.

## How access works

- Every table has RLS on. Supabase's default grants to `anon` and `authenticated`
  are revoked, so each grant in the migrations is deliberate.
- Private data (date of birth, account status, banned-email hashes, audit log,
  rate limits) lives in the `private` schema, which the Data API cannot reach.
- Users act only through `security definer` functions that check `auth.uid()`.
- The service-role key is used only on the server: for the server-only functions
  (`rate_limit_hit`, `signup_college`, `register_photo`, `media_deleted`) and for
  Storage uploads, deletes and signed URLs.

## Swiping and matches

- `private.can_see(viewer, target)` is the single rule for who may see whom:
  both active with a complete profile, neither paused, no block either way,
  each fits the other's "show me", and hide-own-college hides people both ways.
- `get_deck` returns only public card fields (nickname, age, college, bio,
  interests, photo paths) and is rate limited to slow scraping.
- Nobody can read `swipes`, so "who liked me" is never exposed. Swiping on
  someone you can't see returns the same `not_visible` whether they exist or not.
- A like is final; a pass hides someone for 30 days.
- Woman–man matches: the woman moves first within 24 hours. The deadline is
  enforced when matches are read (and when messages are sent, phase 4), and
  `expire_overdue_matches()` marks them expired on a schedule.

## Chat and disappearing messages

- Every message disappears 24 hours after it is sent. A view-once message is
  deleted for both people the moment the recipient opens it (`open_view_once`
  returns the content and deletes it in one step), or after 24 hours unopened.
  Its content is never in the readable `messages` row.
- Expiry is enforced three ways: RLS hides anything past `expires_at`;
  `sweep_expired()` deletes rows and queues files (pg_cron every 5 minutes, set
  up by 0004 if the `pg_cron` extension is enabled); and `GET /api/cron/sweep`
  (with `Authorization: Bearer $CRON_SECRET`) deletes the queued files from
  Storage. **Schedule that route every 5 minutes**: on Vercel Hobby (cron at most
  daily) run [`scripts/schedule-sweep.sql`](scripts/schedule-sweep.sql) once in
  Supabase (pg_cron + pg_net); `vercel.json` adds a daily Vercel Cron as a
  fallback. On Vercel Pro a 5-minute Vercel Cron works instead. Until it runs,
  expired files are unreachable but still stored.
- Voice notes: recorded in the browser, type checked from the file's bytes,
  uploaded by the server to the private `voice` bucket only after the send rules
  pass, played through 60-second signed links.
- In woman–man matches the man can't send until she has.
- Realtime delivers new messages through RLS-checked inserts; we don't subscribe
  to delete events (they aren't filtered). Nothing is stored offline: no service
  worker cache, no localStorage, `no-store` on every response.
- Screenshot deterrents only (browsers can't block screenshots, and the app says
  so): a watermark with the viewer's nickname and a code tied to their account,
  the chat hides when the app loses focus, and copy/long-press are disabled.
- Supabase backups may hold deleted rows for their retention window; the
  privacy policy must say so.

## Voice calls

- WebRTC through LiveKit (Cloud or self-hosted; set `LIVEKIT_URL`, key and
  secret, or leave them empty to turn calls off). Audio only, never recorded;
  egress is never used. Audio goes through LiveKit's server, so neither person
  sees the other's IP address, and no phone numbers are involved.
- Calls open only in a live, unblocked match where messaging has started (in a
  woman–man match, after her first message). `start_call` / `answer_call` /
  `end_call` enforce this; two people calling at once share one call.
- The browser gets a 10-minute token for one room, microphone only (no camera,
  screen share, data or room admin). Its identity is just `caller`/`callee` and
  the nickname, so LiveKit never receives user ids, emails or phone numbers.
- Incoming calls arrive through RLS-filtered Realtime. Unanswered rings become
  missed after 45 seconds. Hanging up closes the room for both people.
- Set the LiveKit webhook to `https://<domain>/api/livekit/webhook`; it is
  signature-checked and marks calls ended when the room closes.
- Call metadata (who, when, outcome) is deleted after 30 days. No audio exists.
- **Check before launch:** which region LiveKit Cloud processes calls in (a
  cross-border transfer under the DPDP Act), or self-host in Mumbai.

## Safety, complaints and admin

- **Users:** block (ends the match and any call), unmatch, report (also blocks;
  the reported person isn't told who), pause, hide from own college, feedback,
  complaints with a ticket and tracking code, data export
  (`/api/me/export`, JSON) and account deletion (type DELETE).
- **Evidence:** a report freezes the reported profile and the remaining
  conversation (including unopened view-once content) and copies their photos
  and voice notes into the private `evidence` bucket. It survives chat expiry
  and account deletion, then is deleted on the retention schedule.
- **Intimate-image reports** go to a 2-hour urgent queue and hide the reported
  profile until a moderator reviews. Government/court orders are logged by
  staff with a 3-hour clock from receipt. Deadlines live in `private.deadlines`.
- **Grievance officer page** (`/legal/grievance`) works signed out: complaint
  form, status check by ticket + code. Officer details come from
  `GRIEVANCE_OFFICER_*` env vars.
- **Admin console** (`/admin`): combined queue with countdowns, report
  evidence, decisions, bans (account locked, email hash blocked, auth user
  banned, calls cut), grievances, order logging, feedback, audit log (admins
  only). Every function needs a staff role **and** a two-factor (TOTP) session;
  viewing evidence is itself audited.
- **Granting staff** is done only in SQL by the project owner:
  `insert into private.staff (user_id, role) values ('<uuid>', 'admin');`
  Roles: `admin`, `moderator`, `grievance_officer`.
- Turn on **MFA (TOTP)** in Supabase Authentication settings for staff.
- Retention: see [docs/RETENTION.md](docs/RETENTION.md).

## Photos

- Uploads go to a Server Action, never straight to Storage. `sharp` decodes the
  file (type taken from its content, not its name), applies the EXIF rotation,
  re-encodes to WebP at most 1440px, and drops all metadata: EXIF, GPS, camera
  serial, XMP, IPTC and ICC. `src/lib/images.test.ts` proves it.
- The `photos` bucket is private with no Storage policies, so users can't list,
  read or write it. The server signs URLs for 120 seconds, only for photos the
  user is allowed to see.
- Deleted photos are queued in `private.media_deletions`; the server removes the
  file at once and a scheduled sweep (phase 4) retries failures.
- Rate-limit keys are HMAC hashes, never raw emails or IPs. The email between the
  two sign-in steps sits in an httpOnly cookie, never in a URL.
- Every page renders per request with a fresh CSP nonce; responses are `no-store`.

## Offline and the service worker

`public/sw.js` exists only so the app can be installed. It caches hashed build
files and icons, nothing else: pages, API responses, messages, photos and voice
notes always go to the network and are never stored offline.

## Logging

The app logs no request bodies, message text, emails, dates of birth or phone
numbers. Error pages show only a digest. Rate-limit keys are HMAC hashes. The
cron endpoint returns counts only. Review your host's and Supabase's request
logs before launch (see the checklist).

## Age check

Date of birth is self-declared and checked on the server against today's date in
India. **Self-declared age is weak: anyone can type a false date.** An under-18
answer locks the account (the date is not stored) so it can't simply be retried.
A stronger option, DigiLocker "over 18" verification, is proposed for before launch.
