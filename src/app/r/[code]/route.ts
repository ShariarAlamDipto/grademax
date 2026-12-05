import { type NextRequest, NextResponse } from "next/server"
import { normalizeCode } from "@/lib/referrals/code"
import { REF_COOKIE, REF_COOKIE_MAX_AGE_SECONDS } from "@/lib/referrals/constants"
import { publicOrigin } from "@/lib/safeRedirect"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// A referral link. It does no database work and counts nothing: it only
// remembers the code in an httpOnly cookie and sends the visitor to sign up, so
// link-preview crawlers and curious clicks cost nothing and prove nothing. The
// code is re-validated against the database when the new account signs in.
// The destination is fixed, so this cannot be used as an open redirect.
export async function GET(request: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const { code: raw } = await ctx.params
  const code = normalizeCode(raw)
  const target = new URL("/login", publicOrigin(request))
  target.searchParams.set("mode", "signup")

  const response = NextResponse.redirect(target)
  response.headers.set("Cache-Control", "no-store")
  response.headers.set("Referrer-Policy", "no-referrer")
  if (code) {
    target.searchParams.set("ref", code)
    const withRef = NextResponse.redirect(target)
    withRef.headers.set("Cache-Control", "no-store")
    withRef.headers.set("Referrer-Policy", "no-referrer")
    withRef.cookies.set(REF_COOKIE, code, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: REF_COOKIE_MAX_AGE_SECONDS,
    })
    return withRef
  }
  return response
}
