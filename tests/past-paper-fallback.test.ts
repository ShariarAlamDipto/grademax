import { test } from "node:test"
import assert from "node:assert/strict"
import { nearestPastPaperPath } from "../src/lib/pastPaperFallback"

const paper = { id: "x", paperNumber: "Unit_1", pdfUrl: "https://a", markschemePdfUrl: null }
const index = {
  bySession: new Map([
    ["ial-physics/2024/jan", [paper]],
    ["maths-a/2022/jan", [paper]],
  ]),
  byLeaf: new Map([["ial-physics/2024/jan/paper-unit-1", paper]]),
  yearsBySubject: new Map([
    ["ial-physics", new Set([2024])],
    ["maths-a", new Set([2022])],
  ]),
}

test("old underscore paper slug goes to the hyphen page", () => {
  assert.equal(
    nearestPastPaperPath(index, "ial-physics", "2024", "jan", "paper-unit_1"),
    "/past-papers/ial-physics/2024/jan/paper-unit-1",
  )
})

test("season and slug case are normalised", () => {
  assert.equal(
    nearestPastPaperPath(index, "ial-physics", "2024", "Jan", "Paper-Unit_1"),
    "/past-papers/ial-physics/2024/jan/paper-unit-1",
  )
})

test("a paper no longer published falls back to its session", () => {
  assert.equal(
    nearestPastPaperPath(index, "maths-a", "2022", "jan", "paper-4hr"),
    "/past-papers/maths-a/2022/jan",
  )
})

test("a removed session falls back to the year, then the subject", () => {
  assert.equal(nearestPastPaperPath(index, "maths-a", "2022", "may-jun", "paper-1"), "/past-papers/maths-a/2022")
  assert.equal(nearestPastPaperPath(index, "maths-a", "2022", "may-jun"), "/past-papers/maths-a/2022")
  assert.equal(nearestPastPaperPath(index, "maths-a", "2020", "may-jun", "paper-1"), "/past-papers/maths-a")
  assert.equal(nearestPastPaperPath(index, "maths-a", "2020"), "/past-papers/maths-a")
})

test("unknown subjects and garbage years get no redirect target beyond the subject", () => {
  assert.equal(nearestPastPaperPath(index, "ial", "statistics-3", "2023"), null)
  assert.equal(nearestPastPaperPath(index, "maths-a", "statistics-3"), "/past-papers/maths-a")
})

test("a live page returns its own path so callers never redirect to themselves", () => {
  assert.equal(
    nearestPastPaperPath(index, "ial-physics", "2024", "jan", "paper-unit-1"),
    "/past-papers/ial-physics/2024/jan/paper-unit-1",
  )
  assert.equal(nearestPastPaperPath(index, "ial-physics", "2024", "jan"), "/past-papers/ial-physics/2024/jan")
  assert.equal(nearestPastPaperPath(index, "ial-physics", "2024"), "/past-papers/ial-physics/2024")
})
