import { type NextRequest, NextResponse } from "next/server"
import { createServerClient } from "@supabase/ssr"
import { getSupabaseAdmin } from "@/lib/supabaseAdmin"
import { publicOrigin, safeNextPath } from "@/lib/safeRedirect"
import { trackServerEvent } from "@/lib/siteEvents"
import { grantWelcomePro } from "@/lib/welcomePro"
import { runReferralAttribution } from "@/lib/referrals/attach"
import { isMissingVerifierError } from "@/lib/authCodeRescue"

// An account created or confirmed this recently is a sign-up, not a returning sign-in.
const NEW_ACCOUNT_WINDOW_MS = 10 * 60 * 1000

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  // Same-site relative paths only — blocks open-redirect via ?next=//evil.com
  const next = safeNextPath(url.searchParams.get("next"))

  // Not url.origin: behind the Docker proxy that is https://0.0.0.0:3000
  const origin = publicOrigin(request)
  const redirectTo = new URL(next, origin)

  if (code) {
    const response = NextResponse.redirect(redirectTo)

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll()
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) => {
              response.cookies.set(name, value, options)
            })
          },
        },
      }
    )

    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      // Ensure a profiles row exists for new users (Google OAuth creates
      // auth.users but nothing auto-creates the public.profiles row)
      try {
        const { data: { user: authUser } } = await supabase.auth.getUser()
        if (authUser) {
          const db = getSupabaseAdmin() || supabase
          await db.from("profiles").upsert(
            {
              id: authUser.id,
              email: authUser.email ?? null,
              full_name:
                (authUser.user_metadata?.full_name as string) ||
                (authUser.user_metadata?.name as string) ||
                null,
              avatar_url: (authUser.user_metadata?.avatar_url as string) || null,
              role: "student",
            },
            { onConflict: "id", ignoreDuplicates: true }
          )
          // A student signing in for the first time gets the 7-day welcome
          // Pro pack. Needs the service-role client; never blocks sign-in.
          const admin = getSupabaseAdmin()
          if (admin) {
            await grantWelcomePro(admin, authUser.id).catch((err: unknown) => {
              console.error("[auth/callback]", err instanceof Error ? err.message : err)
            })
          } else {
            console.error("[auth/callback] welcome Pro skipped: service-role client unavailable")
          }
          // Referral: only after the welcome pack, and only for a brand-new
          // account. It never blocks sign-in (see referrals/attach.ts).
          if (admin) await runReferralAttribution(admin, request, response, authUser)
          // New = the account was just created (Google) or its email was just
          // confirmed (an email sign-up finished later, possibly days after).
          const isRecent = (iso?: string | null) => !!iso && Date.now() - new Date(iso).getTime() < NEW_ACCOUNT_WINDOW_MS
          const isNewAccount = isRecent(authUser.created_at) || isRecent(authUser.email_confirmed_at)
          await trackServerEvent(isNewAccount ? "sign_up" : "sign_in", "/auth/callback")
        }
      } catch {
        // Non-fatal — profile can be created later via profile page
      }

      return response
    }

    // A short reason only (Supabase's error code), never the message text.
    await trackServerEvent("sign_in_failed", "/auth/callback", error.code ?? "exchange_failed")
    // Confirmation link opened on another device: the email is confirmed, the
    // student just signs in here (that sign-in runs the welcome pack and referral).
    if (isMissingVerifierError(error.message)) {
      const login = new URL("/login", origin)
      login.searchParams.set("confirmed", "1")
      login.searchParams.set("next", next)
      return NextResponse.redirect(login)
    }
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(error.message)}`, origin)
    )
  }

  return NextResponse.redirect(redirectTo)
}
