# GradeMax roadmap: referrals, ambassadors, dashboard, ladder, copy checker (5 Dec 2026)

Single place that says what is being worked on and what the user decided. Update the status
column when a phase moves. Nothing in here contains a key, password or `.env.local` value.

## 0. Status

| # | Work | Status |
| --- | --- | --- |
| 1 | Referral program (members + campus ambassadors) and welcome pack 15 → 7 days | **Migration 50 applied to the live database 5 Dec 2026 (verified); code pushed to V1 / imrul-deploy 5 Dec.** Needs `REFERRAL_HASH_SECRET` on the server, or referrals stay switched off. See section 1 "Verification" |
| 2 | Student progress dashboard (apply migration 45 with its self-reported leaderboard removed) | Planned |
| 3 | Typed-answer flashcards (server-checked) + school squads + ladder v0 | Planned |
| 4 | Copy checker, Physics 4PH1 first (`docs/copy-checker-plan-2026-11-27.md`) → ladder v1, auto-marking feedback, squad mocks | Planned, blocked on rubric read, OCR gate, gold set, AI budget |
| 5 | Weak-topic autopilot (dashboard weakness → worksheet + flashcards) | Idea |

## 1. Referral program: decisions (user, 5 Dec 2026)

- **Reward at a new email signup** (a confirmed email: Google, or an email link confirmed).
- **Two tiers.** Everyone is a member with a link: **3 days** of Pro per signup. Campus
  ambassadors: **5 days** per signup plus perks. (Raised from 2 / 3 on 9 Dec 2026 by
  migration 51, applied live the same day; monthly caps and velocity limits unchanged.)
- **Perks for ambassadors (all of them):** badge, higher cap, early access, certificate, a
  mention on social (only with the ambassador's consent). **Badges are named after
  astronomy:** Comet 1, Moon 5, Planet 15, Star 40, Nebula 80, Galaxy 150 qualified signups.
- **Cap:** `pro_until` can never be more than **180 days ahead**, for both tiers. Monthly
  rewarded signups: 10 for members, 30 for ambassadors (my numbers; the user only gave 180 days).
- **Welcome pack:** 15 → **7 days**. Students who already exist keep the 15-day bulk grant.
- **Ambassador applications:** any student can apply, from `/improvements`. Admin approves in
  `/admin/referrals`.
- "Unbreakable" is read as: every exploit has a hard, bounded worst case, and the database
  (constraints + one transactional function) is the final authority, not the app code.

### How it works
1. Every student gets a random 8-character code (`referral_profiles`). Link: `/r/CODE`.
2. `/r/CODE` only sets an httpOnly cookie (30 days) and sends the visitor to sign-up. No
   database work, nothing counted, so link-preview crawlers do nothing.
3. Email sign-ups also carry the code in `user_metadata.ref_code`, so a confirmation opened on
   another device still counts.
4. After sign-in (`/auth/callback`, `/api/auth/refresh`) the welcome pack is granted first,
   then `attributeReferral()` runs. A returning user costs no query: accounts older than 7
   days exit before any database call.
5. `referral_record()` (security definer, service role only) does the whole decision and the
   award in one transaction under a row lock on the referrer.

### Loophole map (what stops each)
| Loophole | Defence |
| --- | --- |
| Self-referral, alias emails (`a.b+x@gmail.com`) | Email normalised then HMAC-hashed; referrer hash = referred hash is rejected |
| Same email re-registering after deleting the account | `referred_email_hash` is UNIQUE and survives account deletion |
| Referral loops (A→B→A) and rings | The referred account must be **newer** than the referrer (checked in SQL); every edge goes old → new, so no cycle can exist |
| Existing users clicking a link | A link only counts **at sign-up**: the account must be made after the launch date and within 7 days, and its email confirmed within the last **60 minutes** (`SIGNUP_WINDOW_MINUTES`). An existing account signing in through a link, or writing a code into its own `user_metadata` later, is refused in the app and again in SQL (`not_new_signup`, no row written). Signing in itself works as normal; the login page tells them it does not count |
| One account counted twice, or race / double callback | `referred_id` UNIQUE + `ON CONFLICT DO NOTHING` + referrer row lock |
| Fake or throwaway emails | Confirmed email required, disposable domains rejected, velocity holds |
| Farming from one person | Hold for review at 5 referrals/24h per referrer and 3/24h per IP hash; monthly caps; 180-day ceiling |
| Editing pro_until from the browser | Existing guard trigger; all writes via service-role SQL functions; RLS on, no client policies |
| Changing the cookie or metadata | Code is re-validated in the database; suspended or non-student referrers reject |
| Reward then fraud | `referral_void()` claws the days back; ambassadors can be suspended |
| Teachers / admins earning | Referrer must be role `student` |
| Privacy | IP / user-agent / email stored only as HMAC hashes (secret in env, never in the repo); referrer sees "Friend 1, rewarded", never a name or email |
| Missing secret | The program fails closed (no attribution) and logs one line |

Residual risk (cannot be removed, only bounded): a person who makes real new email accounts
slowly, from different networks, can earn at most 20 days a month as a member (90 as an
ambassador), never beyond 180 days ahead.

### Files
`supabase/migrations/50_referrals.sql` · `src/lib/referrals/*` · `src/app/r/[code]/route.ts`
· `src/app/api/referrals/*` · `src/app/api/admin/referrals/route.ts` · `/referrals`,
`/referrals/certificate`, `/admin/referrals` · tests `tests/referrals.test.ts`.

**Deploy order** (migration done 5 Dec): set `REFERRAL_HASH_SECRET` on the server (any random string of 16+ characters; it
is never committed; if it ever changes, old email hashes stop matching, so keep it) → apply migration
50 in the Supabase SQL editor → deploy. Until the migration is applied, referrals do nothing and
`/referrals` says the program is not switched on. The 7-day welcome pack ships with this deploy.

### Verification (5 Dec 2026)
- `npm test`: 247 tests pass (`tests/referrals.test.ts`, `tests/referral-link-route.test.ts`,
  `tests/welcome-pro.test.ts`; one test checks that the SQL and TypeScript carry the same numbers).
  `tsc` and `eslint` are clean for the new files.
- `scripts/test_referrals_sql.py`: applies the real migration to a throwaway Postgres and attacks it
  (46 checks: replay, re-registering with the same email, loops, self-referral, velocity holds and
  release, junk signups that must NOT cause holds, same-domain bursts, monthly cap, 180-day ceiling,
  void, suspended / teacher referrers, ambassador approval, privileges, concurrent races). It caught
  two real bugs during the build (self-referral raised a constraint error; an unqualified column name
  clashed with an output column). Setup is in the script's header. Not part of `npm test` (needs the
  Postgres wheel), so run it whenever 50_referrals.sql changes.
- Two independent reviews (code + security) found no way to earn Pro days without a genuine new
  confirmed signup. Fixed from them: junk/refused signups no longer count towards velocity (could be
  used to grief a referrer); approval no longer lifts a suspension; teachers cannot be approved;
  voiding cannot rewrite a refusal; admin actions report no-ops; referred account age is read inside
  SQL, not trusted from the app; same-uncommon-domain bursts are held; idempotent replays no longer
  take the referrer's row lock; attribution has a 4 s timeout so sign-in can never stall; dates shown
  to referrers are whole days; accessibility fixes.
- **Scale and stress test** `scripts/stress_referrals_sql.py` (same setup as above; about 20 minutes at the
  default size). A: a 120-day simulated rollout (3,000 students, 120 ambassadors, farmers, replays,
  re-registrations, loop and self-referral attempts, junk emails, teachers, suspended referrers, admin
  release/reject/void/suspend/promote): every call is compared with an independent Python model of the
  rules (status, days, reason and the referrer's `pro_until` to the millisecond). Also tests the real
  Dhaka month boundary to the second. B: 48 threads fighting over 6 hot referrers and shared emails.
  C: 300,000-row table, index use and latency. Global invariants: one row per person and per email,
  every accepted edge goes older → newer, no cycle, no teacher paid, caps and ceiling held.
- `tests/referrals-fuzz.test.ts` (in `npm test`): 50,000 random emails (folding idempotent, Gmail aliases
  collapse, different mailboxes never merge), 200,000 codes (all pass the SQL CHECK, alphabet even),
  20,000 random sign-ins through the attribution flow (never throws, ineligible accounts never touch
  the database, the raw email never leaves the app).
- Admin "Totals per person" tab: lifetime valid signups per referrer, which keep counting after the
  180-day ceiling or a monthly cap (stored as `capped`, 0 days), for manual rewards.
- Dashboard (5 Dec): "Pro days left" bar (measured against 180 days), the full referral setup as a
  section (`#refer`, shared `ReferralHub` with WhatsApp / Facebook / Telegram / email / copy sharing),
  and the account menu now says Dashboard (My Profile is a button inside it). Worksheet Generator and
  Test Builder show "Refer a friend to get Pro access" (`ReferProNudge`) to students on the question
  limit, and the limit message now points to referrals instead of "contact us".
- `/ambassador` (public, 5 Dec): explains the perks (incl. what early access means: automatic marking,
  squads/leaderboards, more flashcard subjects, invites in the Discord ambassador channel), the badge
  ladder, how to join and the rules, and holds the application form. **Joining the GradeMax Discord is
  required**: the form asks for the Discord username (`ambassador_applications.discord_username`, same
  pattern in SQL and `src/lib/referrals/discord.ts`, test-enforced) and a "I have joined" tick; the admin
  queue shows the name so the admin can check the member list before approving. Not added to the
  sitemap yet (`sitemap.ts` holds someone else's uncommitted edits).
- Ambassadors must be from a **school or a coaching centre** (user decision, 5 Dec):
  `ambassador_applications.institution_type` is NOT NULL, `school` or `coaching`; the form, API and admin
  queue carry it, and the certificate prints "Representing <name>" from the approved application.
- **Live database (5 Dec):** migration 50 applied in one transaction through the session pooler. Checked live: 3 tables
  with RLS and no client policies; anon/authenticated have no table or function rights (also checked through the
  REST API with the browser key); tier rules (2, 10, 5) / (3, 30, 15); then, inside a transaction that was rolled back,
  a new signup paid 2 days (3 since migration 51) through the live profile guard trigger, a replay paid nothing, an existing account was
  refused with no row, a pre-launch account and a wrong code were refused, void took the days back, an approval
  worked, a "university" application was refused. Nothing from the check remained.
- Not done: clicking through the logged-in UI in a browser.
- **Migration 51 (9 Dec):** `referral_tier_rules` now returns (3, 10, 5) / (5, 30, 15). Guarded apply (refused unless the
  live values were still 2 / 3), old definition saved in `data/backups/referral_days_2026-12-09/`. Rolled-back live test:
  a member's new signup paid 3 days, the same referrer as an approved ambassador was paid 5, every refusal still held.
- **Why no referral had counted in production (found 6 Dec):** Supabase's redirect allow-list lacks www.grademax.org, so
  sign-ins return to the Site URL (old domain) and `/auth/callback` never ran: no welcome pack, no referral. Code fix:
  `src/lib/authCodeRescue.ts` (proxy forwards `/?code=` to the callback). Dashboard fix (user): Site URL
  `https://www.grademax.org`, Redirect URLs `https://www.grademax.org/**` and `https://grademax.org/**`.
- **Migration 52 + app (9 Dec), modelled on how established programs work (Dropbox-style two-sided
  reward; Impact/Dub-style attribution where a code given on purpose beats a cookie and the code
  is kept server-side):**
  - The friend gets `FRIEND_BONUS_DAYS` (3) on top of the welcome pack when the referral is rewarded,
    or capped only for the referrer's limits; held rows pay on release; a void takes it back.
  - A friend's code field on sign-up (`/login`); Google carries it as `?ref=` on the callback.
  - "Did a friend invite you?" on `/referrals` (`POST /api/referrals/claim`, 5 tries an hour) for the
    first 7 days (a late claim: skips the 60-minute window only).
  - When a sign-up cannot be recorded at the time (secret missing, database error) its code is kept
    in `app_metadata.referral_pending` and recorded at the next sign-in.
  - Payment stays at sign-up (user's decision, 9 Dec).
  - **Order:** apply migration 52 BEFORE deploying the app (the app sends `p_late_claim` and reads
    `friend_days_awarded`; the migration is safe for the old app).

### Accepted risks (known, bounded, your call)
- **Payout needs no activity** (your decision). The real cost of farming is a confirmed mailbox per
  signup, capped at 20 days/month per member (90 for an ambassador). If it is ever abused, add the
  activity gate (a download within 7 days) in `_referral_award`.
- **Welcome pack is farmable with email aliases** (existing behaviour, now 7 days not 15). Fix when
  wanted: a `welcome_grants` table keyed by the same normalised email hash.
- **Lost update on `pro_until`:** admin grants and the bulk grant read, add, then write in the app, so
  a grant in the same few milliseconds as a referral award could overwrite one. Needs both at once.
- **Rotating `REFERRAL_HASH_SECRET`** erases the one-reward-per-person memory. Never rotate it.
- **Rate limit fails open** if its database function is missing; the one-pending-application index
  still bounds `/api/referrals/apply`.
- **Holds are not auto-released**; an admin must review them at `/admin/referrals`.

### Ambassador perks and who sees what
Badge (astronomy ladder), higher caps (30 / month, 15 per day before review), early access (flag
`perks.earlyAccess` in `/api/referrals/me`; future tools gate on `tier = ambassador`), certificate
(`/referrals/certificate`), social mention (only with the consent box on the application).

## 2. Student progress dashboard (planned)
Tiles: attempted questions, total marks, average %, strongest / weakest topics, subjects needing
revision, weekly study, improvement over time. Migration 45 (not applied) holds the tables.
Rules: data is labelled **self-reported** until auto-marking fills it; **never feeds the
ladder**; drop or disable `subject_leaderboard()` (it ranks self-typed scores) when applying 45;
its insert policies let a user write any score, which is fine only because it stays private.

## 3. Ladder, squads, mocks (planned)
- Points come from (a) flashcards **checked by the server** (typed answers; self-rated "Got it"
  earns nothing on the ladder, answers currently ship to the browser) and (b) the automated copy
  checker once it passes its gold-set gates (false-award ≤ 3%).
- School teachers are **squad leaders**: create a squad, approve the roster, open and close timed
  sittings. They do **no marking**. Teachers get no points or perks from their students' scores.
- Squads compete by the average of their top N members (minimum active members), and everyone
  also competes globally. Leaderboards are daily snapshots, cached, opt-in, nicknames only.
- Known unfixable: a handwritten copy of a public mark scheme looks like real work. Defences:
  generate-to-upload time floor, anomaly checks against flashcard history, prize results only
  from squad sittings with a server-side window.

## 4. Auto-marking and feedback (planned)
Same system as the copy checker plan. Typed-answer mode first (cheap), then handwriting. Open:
AI provider and monthly budget, about 30 real marked scripts (gold set), OCR accuracy gate.

## 5. Rules that apply to all of the above
Public repo: no secrets in code, docs or commits. Migrations are additive and applied by the
user. Stage files by name; do not commit the whole tree. Server writes only for anything that
affects Pro days or ranking.
