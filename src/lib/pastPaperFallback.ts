import type { PapersIndex } from "./papersIndex"
import { normalizePaperToken } from "./paper-slugs"

/**
 * Nearest live /past-papers page for a URL that may no longer resolve.
 *
 * Google still crawls hundreds of old paper URLs (GSC "Not found (404)", Oct
 * 2026): IAL papers under the old `paper-unit_1` slug (now `paper-unit-1`),
 * papers since dropped from a session, and whole removed sessions such as
 * 2020 May-Jun. Redirecting each to its exact page, or else to its session,
 * year or subject page, keeps the links' value instead of a 404.
 *
 * Returns the path of the deepest page that exists. A live URL returns its own
 * path, so callers redirect only when the result differs from the request.
 * Returns null when the subject itself has no papers.
 */
export function nearestPastPaperPath(
  index: Pick<PapersIndex, "bySession" | "byLeaf" | "yearsBySubject">,
  subject: string,
  year: string,
  season?: string,
  paperSlug?: string,
): string | null {
  const years = index.yearsBySubject.get(subject)
  if (!years) return null
  const subjectPath = `/past-papers/${subject}`

  if (!/^\d{4}$/.test(year) || !years.has(Number(year))) return subjectPath
  const yearPath = `${subjectPath}/${year}`
  if (season === undefined) return yearPath

  const normalizedSeason = season.trim().toLowerCase()
  const sessionPapers = index.bySession.get(`${subject}/${year}/${normalizedSeason}`)
  if (!sessionPapers || sessionPapers.length === 0) return yearPath
  const sessionPath = `${yearPath}/${normalizedSeason}`
  if (paperSlug === undefined) return sessionPath

  const token = normalizePaperToken(paperSlug.trim().replace(/^paper[-_]/i, ""))
  const candidate = `paper-${token}`
  if (token && index.byLeaf.has(`${subject}/${year}/${normalizedSeason}/${candidate}`)) {
    return `${sessionPath}/${candidate}`
  }
  return sessionPath
}
