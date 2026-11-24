import { test } from "node:test"
import assert from "node:assert/strict"
import {
  joinList,
  availabilityText,
  sessionSummaryText,
  yearSummaryText,
  sittingsText,
} from "../src/lib/pastPaperFacts"

test("joinList reads like English", () => {
  assert.equal(joinList([]), "")
  assert.equal(joinList(["Paper 1"]), "Paper 1")
  assert.equal(joinList(["Paper 1", "Paper 2"]), "Paper 1 and Paper 2")
  assert.equal(joinList(["Unit 1", "Unit 2", "Unit 3"]), "Unit 1, Unit 2 and Unit 3")
})

test("availabilityText names what is published", () => {
  assert.match(availabilityText(true, true), /question paper and the mark scheme/)
  assert.match(availabilityText(true, false), /mark scheme .* not published here yet/)
  assert.match(availabilityText(false, true), /question paper .* not published here yet/)
})

test("sessionSummaryText counts papers and mark schemes", () => {
  const all = sessionSummaryText(
    [{ label: "Paper 1", hasMs: true }, { label: "Paper 2", hasMs: true }],
    "May/June", "2023",
  )
  assert.equal(all, "2 papers were sat in the May/June 2023 session: Paper 1 and Paper 2. Mark schemes are available for both.")
  const some = sessionSummaryText(
    [{ label: "Unit 1", hasMs: true }, { label: "Unit 2", hasMs: false }, { label: "Unit 3", hasMs: true }],
    "January", "2024",
  )
  assert.equal(some, "3 papers were sat in the January 2024 session: Unit 1, Unit 2 and Unit 3. Mark schemes are available for Unit 1 and Unit 3.")
  const one = sessionSummaryText([{ label: "Paper 1", hasMs: false }], "January", "2019")
  assert.equal(one, "1 paper was sat in the January 2019 session: Paper 1. Its mark scheme is not published here yet.")
})

test("yearSummaryText lists the sessions with paper counts", () => {
  assert.equal(
    yearSummaryText(
      [{ name: "January", paperCount: 2, msCount: 2 }, { name: "May/June", paperCount: 3, msCount: 1 }],
      "2022", "Physics",
    ),
    "Physics was examined in 2 sessions in 2022: January (2 papers) and May/June (3 papers). GradeMax has mark schemes for 3 of these 5 papers.",
  )
  assert.equal(
    yearSummaryText([{ name: "January", paperCount: 4, msCount: 4 }], "2023", "Physics"),
    "Physics was examined in 1 session in 2023: January (4 papers). GradeMax has mark schemes for all 4 papers.",
  )
  assert.equal(
    yearSummaryText([{ name: "January", paperCount: 2, msCount: 0 }], "2023", "Physics"),
    "Physics was examined in 1 session in 2023: January (2 papers). Their mark schemes are not published here yet.",
  )
  assert.equal(
    yearSummaryText([{ name: "October/November", paperCount: 1, msCount: 1 }], "2020", "ICT"),
    "ICT was examined in 1 session in 2020: October/November (1 paper). GradeMax has the mark scheme for this paper.",
  )
})

test("sittingsText places this sitting among the others", () => {
  assert.equal(
    sittingsText("Paper 2", "May/June", [2019, 2021, 2023], 2021),
    "GradeMax has Paper 2 from 3 May/June sittings, from 2019 to 2023. The previous sitting was 2019 and the next was 2023.",
  )
  assert.equal(
    sittingsText("Paper 2", "May/June", [2021], 2021),
    "This is the only May/June sitting of Paper 2 on GradeMax.",
  )
  assert.equal(
    sittingsText("Unit 4", "January", [2020, 2024], 2024),
    "GradeMax has Unit 4 from 2 January sittings, from 2020 to 2024. The previous sitting was 2020.",
  )
})
