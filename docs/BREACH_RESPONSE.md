# Personal data breach response plan (DRAFT)

**For legal review. Timelines marked VERIFY must be confirmed against the DPDP
Rules 2025 (Rule 7) and the CERT-In Directions of 28 April 2022 before launch.**

## Who does what

| Role | Person | Backup |
|---|---|---|
| Incident lead (decides, coordinates) | [name, phone] | [name] |
| Technical lead (contain, investigate) | [name, phone] | [name] |
| Grievance officer / communications | [name, phone] | [name] |
| Legal counsel | [firm, phone] | |

Keep this table current. Everyone on it has the runbook below offline.

## Clocks that start when we become aware

| Who to tell | When | Notes |
|---|---|---|
| CERT-In (incident@cert-in.org.in) | Within **6 hours** of noticing a reportable cyber incident | CERT-In Directions 2022. VERIFY scope |
| Data Protection Board of India | **Without delay**, then a detailed report within **72 hours** | DPDP Rules, Rule 7. VERIFY |
| Affected users | **Without delay**, in plain language, through the app and email | What happened, likely impact, what we're doing, what they should do, contact |
| Partner colleges | If their students are affected; after legal advice | |
| Processors (Supabase, LiveKit, email, hosting) | Immediately if the breach is in or through their service | Check each contract's notice duty |

## Runbook

1. **Record** the time you noticed, who noticed, and how. Open a private incident log (no personal data in chat tools).
2. **Contain** (in this order, as relevant):
   - Rotate `SUPABASE_SECRET_KEY` (Supabase → API keys), `RATE_LIMIT_SECRET`, `CRON_SECRET`, `LIVEKIT_API_SECRET`; redeploy.
   - Revoke sessions: Supabase → Authentication → sign out all users if accounts may be compromised.
   - Remove compromised staff from `private.staff`; reset their two-factor.
   - Turn off the affected feature (e.g. unset `LIVEKIT_URL` to stop calls).
   - Make a bucket inaccessible if files leaked (buckets are already private; check for signed URLs being shared).
3. **Preserve evidence**: export the audit log (`admin_audit_log`), Supabase logs and hosting logs for the window. Do not delete anything related.
4. **Assess**: what data, how many people, which colleges, is it ongoing, is sensitive data involved (photos, messages, report evidence, DOB, email)?
5. **Notify** per the table above. Use the templates below; legal counsel reviews before sending.
6. **Fix** the root cause; add a test that would have caught it (RLS tests live in `tests/db`).
7. **Review** within 2 weeks: timeline, what worked, what didn't, changes made. Keep the review with the incident log.

## User notice template

> Subject: Important: a security incident at lowkey
>
> On [date] we found that [what happened, in one sentence]. This may have
> exposed your [data types]. It did / did not include your messages or photos.
> We have [containment steps]. You should [specific steps, e.g. watch for
> messages pretending to be lowkey]. We have reported this to the Data
> Protection Board of India. Questions: [grievance officer contact].

## Board notice: what to include (VERIFY against Rule 7)

Nature, extent, timing and location of the breach; likely impact; measures
taken and planned; the findings about the cause; and the notices sent to users.
