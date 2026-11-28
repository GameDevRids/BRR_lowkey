# Data retention policy (DRAFT, for legal review)

lowkey keeps chat as briefly as possible and keeps safety and legal records
separately, for a fixed time. The same schedule lives in the database table
`private.retention` and is applied by `sweep_expired()` every 5 minutes.

**Status: draft. Every period marked VERIFY needs a lawyer's confirmation
against the current IT Rules, the DPDP Act and Rules, and CERT-In directions.**

| Record | Kept for | Deleted by | Basis |
|---|---|---|---|
| Text and voice messages | 24 hours after sending | RLS hides at 24h; sweep deletes rows and files | Product promise |
| View-once messages | Until opened (then at once), or 24 hours | `open_view_once`, sweep | Product promise |
| Voice note files | Same as their message (view-once voice: 2 min after opening) | `/api/cron/sweep` | Product promise |
| Matches that expired or ended | Row kept (stops re-matching); messages deleted | sweep | Needed for the product |
| Swipes | Until account deletion | Cascade | Needed for the product |
| Call metadata (no audio exists) | 30 days | sweep | Abuse handling |
| Report evidence (profile snapshot, remaining conversation, copied photos/voice) | 180 days after the report is closed | sweep (rows and evidence files) | IT Rules 3(1)(g) preservation (VERIFY) |
| Open reports | Until closed, then as above | Staff | Safety |
| Grievances and takedown orders | 3 years after closure | sweep | Disputes and limitation (VERIFY) |
| Feedback | 1 year | sweep | Product improvement |
| Audit log | At least 1 year; no automatic deletion yet | Nobody (append-only) | DPDP Rules processing logs (VERIFY) |
| Rate-limit counters (hashed keys) | 2 days | sweep | Security |
| Banned-email hashes | Indefinitely (hash only, no email) | Staff on appeal | Stop re-registration of banned users |
| Account and profile | Until the user deletes it | Account deletion (cascade) | Consent |
| Supabase backups | The plan's backup window (e.g. 7 days) | Supabase | Disclose in the privacy policy |

## Account deletion

1. `prepare_account_deletion()` withdraws consents, marks the account deleted,
   ends calls and queues photo files.
2. The server deletes the auth user (service role). Foreign keys cascade to the
   profile, photos, swipes, matches, messages, calls and consents.
3. Reports and grievances keep their snapshot; the link to the user becomes
   null. A reported person's `reported_ref` (a one-way hash) lets staff link
   repeat reports without keeping the account.

## Open questions for a lawyer

- Is 180 days right for report evidence, and does it start at closure or at
  the report?
- Retention for grievance records and takedown orders.
- Does keeping evidence after the reported person deletes their account need
  a specific legal basis under the DPDP Act (legitimate use / legal obligation)?
- CERT-In 2022 directions require logs to be kept for 180 days in India. Which
  of our logs (Supabase, hosting, LiveKit) are in scope, and do they hold
  personal data?
- The 3-year inactive-account erasure rule applies to very large platforms;
  should we adopt it anyway?
