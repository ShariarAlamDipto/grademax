# Flashcards from mark schemes: plan (4 Dec 2026)

Start subject: **Edexcel IGCSE Physics 4PH1**, new specification only (first exams 2019).
Later: Chemistry 4CH1, Biology 4BI1, then Cambridge 0625/0620/0610.
Status (4 Dec 2026, night): **all 8 Physics topics built and live on the dev server at /flashcards; NOT deployed.**
676 cards + 378 "With the paper" cards; the site reads `src/data/flashcards/4PH1.json` (written by the `publish` step).
Signed-out visitors get Tier 1; progress is saved in the browser and synced to the account once migration 48
(`supabase/migrations/48_flashcard_progress.sql`, written, NOT applied) is run. "Add to test" fills the Test Builder
basket. Details for the next agent: AGENTS.md section 10.

---

## 1. The idea in one paragraph

Every card is built from what Pearson actually credits in a 4PH1 mark scheme, not from a
textbook. The front asks a short, basic question about one specification statement. The back
lists the mark-scheme points that earn marks for it, plus what examiners accept and reject.
Under the answer, the card lists the past-paper questions that tested that fact, with buttons to
open the question, see its mark scheme, or add it to a Test Builder basket. Students mark
themselves by ticking the points they remembered, so each review produces a score. A
spaced-repetition scheduler uses those scores to choose which card comes next.

## 2. Why this beats generic flashcards (Quizlet, Save My Exams, Anki decks)

| Generic decks | GradeMax cards |
| --- | --- |
| Written from a textbook; the wording may not match what the examiner credits | Answers are mark-scheme points, with ACCEPT / REJECT lines ("examiner traps") |
| Every card counts the same | Each card shows **how often it is examined** ("asked in 7 of 16 sittings"), and frequent cards come first |
| A card is the end of the line | Each card links to the **real past questions** that tested it: open the QP, check the MS, or add it to a test |
| Score is right or wrong | Score is **points earned / points available**, like a real exam |
| Progress is counted per card | Progress is counted **per specification statement and per topic**, so weak areas feed straight into the Test Builder |
| Basics, calculations and 6-markers are mixed together | **Basics first**: Tier 1 recall cards come before Tier 2 explanations, then Tier 3 extended and practical answers |

This also links our existing products together: flashcards feed the Test Builder and the
worksheets, and use the same question ids, PDFs and marks.

## 3. What we already have for 4PH1 (measured today)

- `data/analysis/live_rebuild/4PH1/copy_checker/units.json`: **550 new-spec questions,
  56 papers (2019 Jan to 2026 Jun), 1,400 question parts**. Each part has its own QP/MS
  regions, marks, the scheme's answer text and the SHA-256 of both PDFs.
- `copy_checker/reads/*.json`: **54 of the 56 papers** already have a typed rubric read:
  **2,204 scheme items and 5,539 creditworthy points**, each with marks, accept, reject,
  numeric value with tolerance, and ecf. Kinds: 1,681 `points`, 344 `any_n`, 157 `mcq`,
  22 `routes`.
- Live `pages` rows (question ids, `qp_page_url`, `ms_page_url`, `difficulty`, topic codes `1`–`8`)
  plus printed marks in `src/lib/printedMarks/4PH1.json`.
- The Test Builder basket lives in `sessionStorage` through `src/lib/basketStorage.ts`, so
  "Add to test" can write to the same key.

**Missing:** the 4PH1 specification text. `data/analysis/specs/` only holds WPH. The
specification statements (1.1 … 8.x, with "know and use the relationship" and Physics-only
markers) are the backbone of the cards, so we need them first.

## 4. What a card holds

```jsonc
{
  "id": "4PH1-2.12-c01",            // spec ref + sequence; stays the same across rebuilds
  "spec_ref": "2.12",              // specification statement
  "topic": "2",                    // live chapter code (Electricity)
  "tier": 1,                       // 1 basic recall, 2 explain/apply, 3 extended/practical
  "type": "recall",                // recall | equation | unit | explain | practical | trap
  "front": "What happens to the resistance of an LDR as light intensity increases?",
  "back": [ { "text": "resistance decreases", "marks": 1 } ],
  "accept": ["resistance goes down"],
  "reject": ["current decreases"],
  "examined": 6,                   // distinct sittings that credited this point
  "sources": [                     // every source is a real scheme item
    { "page_id": "…", "paper": "2022_may-jun_1P", "label": "4(b)(ii)", "item": 3 }
  ]
}
```

Card types, in priority order (basics first, as you asked):

1. **Recall / definition** (Tier 1): "State the unit of…", "What is meant by…". From 1-mark items and MCQ keys.
2. **Equation** (Tier 1): every "know and use the relationship" statement: the word equation, symbols and units.
   These are high yield, and the scheme's numeric items show where students lose marks (units, POT errors).
3. **Explain** (Tier 2): from `any_n` items: "Explain why…". The back is the whole point list,
   and the student ticks the points they gave ("any 2 of 4", scored the same way as the exam).
4. **Practical / method** (Tier 3): describe-an-experiment and 6-mark items, as an indicative point checklist.
5. **Examiner trap**: from REJECT lines that recur: "Why is 'current is used up' not credited?"

Cards that depend on a diagram, graph or drawing are left out of version 1 and flagged for
later image cards.

## 5. Build pipeline (one dedicated script, `scripts/flashcards_igcse_physics.py`)

Follows rule 4 (one script per subject; shared helpers go in `scripts/lib/flashcards_*.py`) and
rule 6 (made by reading, not keyword matching; every read pinned to its PDF hashes).

| Step | Command | Output |
| --- | --- | --- |
| 0. spec | `spec` | Download the Pearson 4PH1 spec PDF and extract `spec_statements.json` (ref, text, topic, `know_and_use`, `physics_only`) |
| 1. corpus | `corpus` | Join `units.json` and `reads/*.json` for 2019+ into one row per scheme item (question text, points, accept/reject, page_id, hashes). Read the 2 missing papers first |
| 2. map | `dump-map` → reading → `merge-map` | Each scheme item → one or more spec statements, with a reason. Read by agents (1–2 at a time) using a rubric in `data/analysis/live_rebuild/4PH1/flashcards/mapping_rubric.md` |
| 3. cluster | `cluster` | Per spec statement, group items that credit the same fact into a draft card, with `examined` = number of distinct sittings |
| 4. write | `dump-cards` → reading → `merge-cards` | Front, back, tier and type written per cluster. **Rule: every back point must cite a source item whose scheme text supports it; nothing is invented** |
| 5. audit | `audit` | Fails on: an unmapped spec statement with exam evidence, a back point without a source, a stale hash, a duplicate front, a Tier 1 card worth more than 2 marks, or a source page_id missing from live `pages` |
| 6. publish | `publish [--execute]` | Writes `public/flashcards/4PH1.v<N>.json` (or R2), one versioned static file |

Estimated size: about 200 spec statements, of which roughly 150 have exam evidence, giving
**350–450 cards** (Tier 1 ≈ 45%, Tier 2 ≈ 40%, Tier 3 + traps ≈ 15%).

**Card content is a static, versioned file, not database rows.** The database is at about
470 MB of the 500 MB free tier, and the site has already gone over its Vercel limits once.
Static JSON is served from a CDN, costs no Supabase reads, and only changes when we publish.

## 6. Storage for progress (migration 48, additive only)

```sql
-- One row per user per card: the scheduler state (FSRS)
flashcard_progress (
  user_id uuid default auth.uid(), card_id text, subject_code text,
  stability real, difficulty real, due_at timestamptz, reps int, lapses int,
  last_score real,            -- points earned / points available on the last review
  best_score real, updated_at timestamptz,
  primary key (user_id, card_id)
)
-- One row per user per day per subject: history for charts without logging every review
flashcard_daily (
  user_id uuid, subject_code text, day date,
  reviews int, points_earned int, points_total int, new_cards int,
  primary key (user_id, subject_code, day)
)
```

Row-level security limits each user to their own rows. A heavy user with 450 cards adds
about 450 small rows, so storage stays bounded. Logged-out visitors keep their progress in
`localStorage`, and it is merged into these tables when they sign in.

Scheduler: **`ts-fsrs`** (the FSRS algorithm used by Anki, MIT licence) instead of writing our own.
A score maps to an FSRS rating: 0% → Again, under 50% → Hard, under 100% → Good,
100% fast → Easy.

## 7. Score tracking students will see

- **Mastery per spec statement**: the average latest score of its cards, weighted by `examined`.
  Rolled up per topic as the progress bars on the subject page (reuse `ProgressBars.tsx`).
- **Due today, streak, and reviews per day** from `flashcard_daily`. This can later feed the student dashboard (migration 45).
- **"Your weak spots"**: the 5 statements with the lowest mastery that are examined most often.
  One button builds a **Test Builder basket from their linked questions**.

## 8. Screens

- `/flashcards`: subject picker (Physics only at launch).
- `/flashcards/4PH1`: a map of the 8 topics with mastery bars, due counts, and "Basics first" (on by default).
- Session view: the card front → **Reveal** → mark-scheme points as tick boxes, with accept/reject
  folded away → **Score** → next card. Keyboard: space to reveal, 1–4 for grades.
- Under every answer: **"Examined in 6 sittings"** chips (Jun 2022 1P Q4(b)…). Each chip offers
  **Open question** (`/viewer`, with the MS beside it), **Add to test** (writes `basketStorage`), and
  **Practise all** (adds every linked question, then opens `/test-builder`).

Rule 3 still applies: the tool pages are not rewritten. `/flashcards` is a new route with its own
`connection()` and gate, and `/test-builder` reads the basket it already restores.

## 9. Phases and gates

| Phase | Work | Gate before moving on |
| --- | --- | --- |
| **0** | Spec extraction; read the 2 papers with no rubric; corpus | Every 2019+ scheme item is in the corpus with valid hashes |
| **1 Pilot** | Topic 2 Electricity only: map, cluster, write about 50 cards; a static HTML preview | **You review the pilot cards**: wording, tiers, which items should become cards |
| **2** | The other 7 topics; audit clean | Audit has 0 failures; you spot-check 30 random cards |
| **3** | Migration 48, `/flashcards` UI, FSRS, localStorage + sync, scores; unit tests for scoring and scheduling, plus an e2e test of one session | Tests green; the full flow works locally |
| **4** | Test Builder links, the weak-spots basket, SEO page copy | Dry run on preview; then deploy (publish data before UI, as always) |
| **5** | Chemistry 4CH1 (already tagged by Pearson sub-topic 1(a)…4(h)), then Biology 4BI1 | Same gates per subject; one script per subject |

## 10. Decisions (made 4 Dec 2026)

1. **Access:** Tier 1 cards are free without login. The full deck (Tier 2, Tier 3, traps) needs login.
   Logged-out progress stays in `localStorage` and merges into the database on sign-in.
2. **How students answer (v1): flip cards.** The front shows the question. A tap flips the card to the
   mark-scheme answer. The student then rates themselves **Missed / Partly / Got it** (→ FSRS Again / Hard / Good;
   "Got it" on a quick flip → Easy). The score per review is 0 / 0.5 / 1.
   **Typed answers are planned now and built later.** Every card keeps the copy-checker rubric fields
   (`kind`, `choose`, point `accept` / `reject` / `numeric` / `ecf`), and the client calls one interface,
   `gradeAnswer(card, response) → { score, matchedPoints }`. In v1, `response` is the self-rating. A
   later typed checker implements the same interface without changing the card files or the progress tables.
3. **Subject:** Physics 4PH1 first. Physics-only (triple-award) statements are included and shown with a badge
   (default; easy to change).
4. **Pre-2019 papers do not count.** `examined` and the question links use 2019+ papers only.

## 11. Risks

- **Mark-scheme wording:** backs restate scheme points in plain words and cite their source. We
  already serve the full MS PDFs, so this adds no new exposure.
- **Database size:** handled by static card files and one progress row per user per card, not a review log.
- **Diagram and graph items** are skipped in v1. Some spec statements (ray diagrams, field patterns) will be
  thinner until image cards exist.
- **Restaging 4PH1 segments makes reads stale.** The audit refuses stale hashes, and the cards are
  rebuilt from the corpus.
