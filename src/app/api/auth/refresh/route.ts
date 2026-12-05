import { type NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@supabase/ssr"
import { getSupabaseAdmin } from "@/lib/supabaseAdmin"
import { grantWelcomePro } from "@/lib/welcomePro"
import { runReferralAttribution } from "@/lib/referrals/attach"

// Refresh the auth session and ensure cookies are properly propagated
// Uses NextRequest/NextResponse pattern to ensure cookies survive
async function refreshSession(request: NextRequest) {
  const response = NextResponse.json({ ok: true })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          // Write cookies onto the outgoing response
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options)
          })
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // Only the login form's password sign-in asks for this (?welcome=1), so the
  // per-page-load refresh from AuthContext costs no extra query. Email
  // sign-ups normally get the pack in /auth/callback when they confirm; this
  // covers a confirmation opened in another browser. Never blocks sign-in.
  if (user && request.nextUrl.searchParams.get("welcome") === "1") {
    const admin = getSupabaseAdmin()
    if (admin) {
      await grantWelcomePro(admin, user.id).catch((err: unknown) => {
        console.error("[auth/refresh]", err instanceof Error ? err.message : err)
      })
      await runReferralAttribution(admin, request, response, user)
    }
  }

  return NextResponse.json({ ok: true, authenticated: !!user }, {
    headers: response.headers,
  })
}

export async function POST(request: NextRequest) {
  return refreshSession(request)
}

export async function GET(request: NextRequest) {
  return refreshSession(request)
}
