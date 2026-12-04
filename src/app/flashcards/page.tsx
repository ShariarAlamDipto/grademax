import { connection } from "next/server"
import { getSupabaseServer } from "@/lib/supabaseServer"
import { publicPageMetadata } from "@/lib/metadata"
import { DEFAULT_FLASHCARD_SUBJECT, buildTopicPayload, getDeck, pickTopicNumber } from "@/lib/flashcards/deck"
import FlashcardsApp from "@/components/flashcards/FlashcardsApp"

export const metadata = publicPageMetadata({
  path: "/flashcards",
  title: "IGCSE Physics Flashcards from Real Mark Schemes (4PH1)",
  description:
    "Free Edexcel IGCSE Physics flashcards built from real mark-scheme points, topic by topic, with the past-paper questions behind every card.",
})

interface FlashcardsRouteProps {
  searchParams: Promise<{ topic?: string | string[] }>
}

export default async function FlashcardsRoute({ searchParams }: FlashcardsRouteProps) {
  // Render per request: what a visitor sees depends on whether they are signed in.
  await connection()

  const deck = getDeck(DEFAULT_FLASHCARD_SUBJECT)
  if (!deck) throw new Error(`flashcard deck ${DEFAULT_FLASHCARD_SUBJECT} is missing`)

  const { topic } = await searchParams
  const topicNumber = pickTopicNumber(deck, typeof topic === "string" ? topic : undefined)

  // Signed-out visitors get the Tier 1 basics; the full deck needs an account (user decision, 4 Dec 2026).
  const { data: { user } } = await getSupabaseServer().auth.getUser()
  const payload = buildTopicPayload(deck, topicNumber, Boolean(user))

  return <FlashcardsApp key={topicNumber} payload={payload} userId={user?.id ?? null} />
}
