# Threat model

What we protect: students' identity (email, DOB), photos, messages, who they
like and match with, report evidence, and their safety offline.

| Threat | Mitigation in the code | Where | Residual risk |
|---|---|---|---|
| Calling Supabase directly with the public key | Default-deny grants, RLS on every table, private schema off the API, all writes through checked functions; CI audit of grants | migrations, `tests/db/grants.test.ts` | Misconfigured dashboard (exposing `private`) |
| Outsiders signing up | Domain allowlist in a Before User Created hook plus a backup trigger; banned-email hashes | 0001 | Hook not enabled in dashboard; alumni keep college email |
| Under-18 users | Server-side DOB check in IST; under-18 locks the account; "looks under 18" urgent reports | 0001, 0006 | **Self-declared age is weak.** Plan: DigiLocker age check |
| Scraping profiles | Deck returns public fields only, paged, rate limited; photo links expire in 120 s | 0003 | Slow, determined scraping by a member |
| Learning who liked you / probing ids | Swipes unreadable; same answer for unseen and non-existent ids | 0003, 0006 | |
| Stalking after a block | Blocks hide both ways, end matches and calls, stop re-matching | 0003, 0006 | Off-platform contact |
| Woman-first rule bypass (rule removed in 0010; row kept for history) | Enforced in `send_message` / `can_call`; gender change limited to once in 30 days | 0002, 0004 | Gender is self-declared |
| Disappearing messages surviving | RLS hides at expiry; sweep deletes rows and files; no offline cache; `no-store` | 0004, `public/sw.js` | Screenshots; backups' window; the other person's memory |
| View-once replay | Content in a private table, returned once and deleted in the same transaction | 0004 | Screenshot or second device |
| Screenshots and recordings | Viewer watermark, hide on blur, no copy. **Cannot be prevented in a browser** | chat UI | Accepted; disclosed to users |
| Photo metadata leaks (GPS, serials) | Server re-encodes with sharp, drops all metadata | `src/lib/images.ts` + test | |
| Malicious uploads | Type from file bytes, size limits, re-encode (photos), allowlisted audio types | images, audio | Malformed audio played by browsers |
| IP exposure in calls | LiveKit SFU relays media; tokens hold no user ids | 0005, `src/lib/livekit.ts` | LiveKit itself sees IPs |
| XSS | React escaping, no raw HTML, nonce-based strict CSP | `src/proxy.ts` | Browser bugs |
| CSRF | Server Action origin checks, SameSite cookies, secrets on cron/webhook | Next.js, routes | |
| Admin abuse | Staff roles granted only in SQL, two-factor required in the database, every view and action audited, append-only log | 0006 | A malicious admin with DB owner access |
| Account takeover | Short-lived OTP, rate limits (ours + Supabase), no passwords | join actions | Compromised college mailbox |
| Personal data in logs | No logging of bodies; hashed rate-limit keys; counts-only responses | throughout | Hosting/Supabase request logs (review) |
| Abuse of reports (false intimate-image reports to hide someone) | Hold lifts when dismissed; reports audited | 0006 | Proposal in AUDIT_2026-11.md; policy question for lawyer |
| Data breach | Least privilege, short-lived links, breach plan | docs/BREACH_RESPONSE.md | |
