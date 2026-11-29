# Launch checklist

Everything below is **unverified** until ticked. The code was built and tested
against a local Postgres (PGlite) with a Supabase stub, never against a real
Supabase project, LiveKit account, email provider or real phones.

## 1. Accounts and money (ask before spending)

- [ ] Supabase project in **Mumbai (ap-south-1)**; choose a plan with backups and point-in-time recovery; note the backup retention window for the privacy notice
- [ ] Email provider for sign-in codes (AWS SES Mumbai or Resend); domain verified (SPF, DKIM, DMARC)
- [ ] LiveKit: Cloud (confirm the processing region) or self-hosted in Mumbai
- [ ] Hosting (e.g. Vercel `bom1`); custom domain; HTTPS
- [ ] Data processing agreements with Supabase, LiveKit, the email provider and the host

## 2. Real data, not fake

- [ ] Replace `supabase/seed.sql` with the **three real colleges and every email domain/subdomain** they use
- [ ] Permission from the colleges to use their names (and whether they want to be involved)
- [ ] Remove the fake `.test` domains from the production database

## 3. Supabase set-up (read each migration, then run 0001 → 0007 in order)

- [ ] Enable `pg_cron` before 0004, or schedule `select count(*) from public.sweep_expired()` every 5 minutes afterwards
- [ ] Run migrations 0001–0008 and the real seed
- [ ] Testing mode is OFF and every test account is deleted (docs/TESTING_MODE.md, step 5)
- [ ] **Auth hook**: Before User Created → `public.hook_before_user_created`; then try signing up with a non-college email and confirm it is refused. **VERIFY the hook's event payload shape** (`event.user.email`) and error format against current Supabase docs
- [ ] Email sign-in only; phone, anonymous and OAuth providers off
- [ ] Magic Link template sends `{{ .Token }}` (a code), OTP expiry ≤ 10 minutes
- [ ] **Email OTP length is 6 digits** (the sign-in form accepts exactly 6)
- [ ] Auth rate limits tightened per person, but check the **project-wide email-sending limit per hour** (custom SMTP) can cover launch-day sign-ups
- [ ] Sign-in calls reach Supabase Auth from the server, so Supabase's per-IP auth limits see the host's IP, not the student's. **VERIFY** how Supabase treats server-side calls (forwarded client IP or a raised limit) before launch, or everyone may be throttled together
- [ ] After 0007: open the deck on the real project once (proves `get_deck` is VOLATILE; it fails in PostgREST's read-only transaction otherwise)
- [ ] Custom SMTP configured
- [ ] Data API exposes `public` only
- [ ] Realtime: confirm `messages` and `calls` are in `supabase_realtime`; confirm Realtime enforces RLS for postgres_changes (two test accounts: one must not receive the other's messages)
- [ ] MFA (TOTP) enabled; grant your own staff role in SQL; complete two-factor at `/admin/mfa`
- [ ] Re-run the RLS checks by hand on the real project with two test accounts (the PGlite stub can differ from real Supabase)
- [ ] Storage: confirm `photos`, `voice`, `evidence` are private and have no policies

## 4. Environment and scheduling

- [ ] All variables in `.env.example` set in the host; secrets only server-side; new random values for `RATE_LIMIT_SECRET` and `CRON_SECRET`
- [ ] Schedule `GET /api/cron/sweep` every 5 minutes with `Authorization: Bearer $CRON_SECRET`: the Vercel project is on a personal (Hobby) account, where cron runs at most daily, so run `scripts/schedule-sweep.sql` in Supabase (pg_cron + pg_net). Confirm expired voice files disappear from Storage
- [ ] Vercel Hobby is for non-commercial use only: move to Pro (or another host) before a public launch
- [ ] Functions run in Mumbai: `vercel.json` sets `bom1`; confirm it in the deployment's function region
- [ ] LiveKit webhook → `https://<domain>/api/livekit/webhook`; confirm calls are marked ended
- [ ] Grievance officer name, email and address set (`GRIEVANCE_OFFICER_*`)
- [ ] Turn off any hosting/Supabase log features that store request bodies; review what request logs contain

## 5. Test on real devices

- [ ] Sign-up end to end with a real college email (code arrives, wrong domain refused, under-18 locks)
- [ ] Photo upload from iPhone (HEIC → JPEG conversion by Safari) and Android; check EXIF is gone in the stored file
- [ ] Voice notes: record and play on iOS Safari (MP4), Android Chrome (WebM), desktop
- [ ] View-once: opens once, gone for both, can't reopen after refresh
- [ ] Messages disappear at 24 hours; sweep deletes files
- [ ] Woman-first: man can't send or call before her first message; match expires after 24 hours
- [ ] Calls: ring, answer, decline, missed after 45 s, hang-up ends for both; works on mobile data; block during a call cuts it
- [ ] Hide-on-blur veil and watermark on iOS, Android, desktop; app switcher preview is covered
- [ ] Installable PWA on Android and iOS (Add to Home Screen); service worker caches no pages or data (DevTools → Application → Cache Storage). Service worker registration could not be confirmed during development: `/sw.js` served correctly, but registration failed inside the Claude desktop app's built-in browser (likely that browser's limitation). Check in real Chrome and Safari
- [ ] Report → evidence copied into the `evidence` bucket; admin can view; ban works and signs the user out
- [ ] Data export downloads and contains only the requester's data
- [ ] Account deletion removes the user and their files; reports stay
- [ ] Accessibility pass (screen reader labels, contrast, keyboard)

## 6. Security

- [ ] Independent security review / penetration test of the deployed app
- [ ] Check response headers and CSP on the live domain (securityheaders.com)
- [ ] HSTS preload only after the domain is stable
- [ ] Dependabot or similar enabled on the GitHub repo
- [ ] Load test the deck, chat and Realtime for the expected number of students

## 7. Legal (with an Indian lawyer)

- [ ] **Verify the IT (Intermediary Guidelines) Amendment Rules 2026** from the Gazette: 3-hour government/court order and 2-hour intimate-image timelines; grievance acknowledgement (24 h), resolution (7 days, was 15) and content-removal complaints (36 h, was 72), now in 0007
- [ ] **Verify DPDP Rules 2025**: commencement dates (most duties from 13 May 2027), Rule 7 breach timelines, rights-request response period, notice contents, consent record-keeping, one-year log retention
- [ ] CERT-In 2022 directions: 6-hour incident reporting; 180-day log retention in India; which logs are in scope
- [ ] Is lowkey a "significant social media intermediary" (user threshold)? If ever, extra officers and duties apply
- [ ] Grievance officer appointed (resident in India) and published
- [ ] Finalise and adopt `docs/legal/PRIVACY.md`, `TERMS.md`, `COMMUNITY_RULES.md` (currently drafts)
- [ ] Retention periods in `docs/RETENTION.md` and `private.retention` / `private.deadlines`
- [ ] Legal basis for keeping report evidence after the reported user deletes their account
- [ ] Whether data export should include messages received from others
- [ ] Whether a man–woman first-move rule and binary gender handling raise any discrimination concerns
- [ ] Auto-hiding a profile on an intimate-image report (victim protection vs. false-report abuse)
- [ ] Cross-border transfer if LiveKit or the email provider process data outside India
- [ ] Data protection impact assessment
- [ ] Breach response plan contacts filled in (`docs/BREACH_RESPONSE.md`)

## 8. Safety operations

- [ ] **A moderator on call 24×7** for the 2-hour intimate-image and 3-hour order clocks (the code tracks deadlines; people must meet them)
- [ ] Moderator guide: what to action, when to involve police, evidence handling
- [ ] Hashing/matching known intimate images (IT Rules expect "technical measures"): evaluate StopNCII or similar
- [ ] **Stronger age verification** before chat (DigiLocker "over 18" attestation): self-declared DOB is weak
- [ ] Yearly re-verification of student status (alumni keep their college email)

## 9. Known gaps in the code

- [ ] No in-app replies to grievance complainants (the officer replies by email)
- [ ] No unblock list
- [ ] No push notifications (incoming calls only ring while the app is open)
- [ ] Data export omits photo files (lists them only)
- [ ] Rate limiting is per user and per hashed IP in Postgres; add a CDN/WAF limit at scale
- [ ] Local tests are blocked on the development PC by Windows Smart App Control (it blocks the test runner's native module); they run in GitHub Actions CI
