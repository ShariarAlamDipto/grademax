/**
 * Sentences for /past-papers pages built from each page's own data (which
 * papers sat, which have a mark scheme, which other sittings exist).
 *
 * GSC, Oct 2026: about 1,240 pages "Crawled - currently not indexed". Season
 * pages carried 37-150 words, and paper pages differed from their neighbours
 * by one word, because their prose was generic advice repeated across
 * thousands of pages. Text built from the data reads differently on every page.
 */

export interface SessionPaperFact {
  label: string
  hasMs: boolean
}

export interface YearSessionFact {
  name: string
  paperCount: number
  msCount: number
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

export function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? ""
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
}

export function availabilityText(hasQp: boolean, hasMs: boolean): string {
  if (hasQp && hasMs) return "Both the question paper and the mark scheme are free PDF downloads."
  if (hasQp) return "The question paper is a free PDF download; the mark scheme for this sitting is not published here yet."
  return "The mark scheme is a free PDF download; the question paper for this sitting is not published here yet."
}

export function sessionSummaryText(papers: readonly SessionPaperFact[], seasonName: string, year: string): string {
  const n = papers.length
  const sat = `${plural(n, "paper was", "papers were")} sat in the ${seasonName} ${year} session: ${joinList(papers.map((p) => p.label))}.`
  const withMs = papers.filter((p) => p.hasMs)
  let ms: string
  if (withMs.length === n) ms = n === 1 ? "Its mark scheme is available too." : n === 2 ? "Mark schemes are available for both." : "Mark schemes are available for all of them."
  else if (withMs.length === 0) ms = n === 1 ? "Its mark scheme is not published here yet." : "Their mark schemes are not published here yet."
  else ms = `Mark schemes are available for ${joinList(withMs.map((p) => p.label))}.`
  return `${sat} ${ms}`
}

export function yearSummaryText(sessions: readonly YearSessionFact[], year: string, subjectName: string): string {
  const list = joinList(sessions.map((s) => `${s.name} (${plural(s.paperCount, "paper", "papers")})`))
  const papers = sessions.reduce((sum, s) => sum + s.paperCount, 0)
  const ms = sessions.reduce((sum, s) => sum + s.msCount, 0)
  const msText = papers === 1
    ? ms === 1 ? "GradeMax has the mark scheme for this paper." : "Its mark scheme is not published here yet."
    : ms === papers ? `GradeMax has mark schemes for all ${papers} papers.`
    : ms === 0 ? "Their mark schemes are not published here yet."
    : `GradeMax has mark schemes for ${ms} of these ${papers} papers.`
  return `${subjectName} was examined in ${plural(sessions.length, "session", "sessions")} in ${year}: ${list}. ${msText}`
}

export function sittingsText(paperLabel: string, seasonName: string, years: readonly number[], currentYear: number): string {
  const sorted = [...new Set(years)].sort((a, b) => a - b)
  if (sorted.length <= 1) return `This is the only ${seasonName} sitting of ${paperLabel} on GradeMax.`
  const i = sorted.indexOf(currentYear)
  const prev = i > 0 ? sorted[i - 1] : undefined
  const next = i >= 0 && i < sorted.length - 1 ? sorted[i + 1] : undefined
  const around = prev && next
    ? ` The previous sitting was ${prev} and the next was ${next}.`
    : prev ? ` The previous sitting was ${prev}.` : next ? ` The next sitting was ${next}.` : ""
  return `GradeMax has ${paperLabel} from ${sorted.length} ${seasonName} sittings, from ${sorted[0]} to ${sorted[sorted.length - 1]}.${around}`
}
