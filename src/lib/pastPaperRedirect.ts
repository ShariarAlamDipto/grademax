import { notFound, permanentRedirect } from "next/navigation"
import { getPapersIndex } from "./papersIndex"
import { nearestPastPaperPath } from "./pastPaperFallback"

/**
 * For a /past-papers URL that does not resolve: 308 to its nearest live page
 * (see nearestPastPaperPath), or 404 when there is none or it is this page.
 */
export async function redirectToNearestPastPaper(
  requestedPath: string,
  subject: string,
  year: string,
  season?: string,
  paperSlug?: string,
): Promise<never> {
  const target = nearestPastPaperPath(await getPapersIndex(), subject, year, season, paperSlug)
  if (target && target !== requestedPath) permanentRedirect(target)
  notFound()
}
