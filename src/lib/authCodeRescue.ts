// When Supabase is given a redirect address that is not on its allow-list, it
// sends the sign-in back to its Site URL (the homepage) with ?code=<uuid>. The
// browser client would then finish the sign-in by itself, and /auth/callback
// (welcome Pro, referral attribution, sign-in analytics) would never run. This
// happened from the 9 Nov 2026 domain move until 6 Dec. The proxy forwards such
// a code to /auth/callback, so the server step runs whatever Supabase's setting is.

const AUTH_CODE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The /auth/callback path for a sign-in code that landed on the homepage, or null. */
export function authCallbackRescuePath(url: URL): string | null {
  if (url.pathname !== "/") return null
  const code = url.searchParams.get("code")
  if (!code || !AUTH_CODE_RE.test(code)) return null
  // Only the code is carried over: /auth/callback then uses its own safe default
  // destination, so nothing in the query can steer the redirect.
  return `/auth/callback?${new URLSearchParams({ code }).toString()}`
}

/**
 * True when /auth/callback could not finish because this browser holds no PKCE
 * code verifier: the confirmation email was opened on another device or in a
 * mail app. Supabase has already confirmed the email by then, so the student
 * only needs to sign in (the password sign-in then grants the welcome pack and
 * counts the referral through /api/auth/refresh?welcome=1).
 */
export function isMissingVerifierError(message: string | null | undefined): boolean {
  return !!message && /code verifier/i.test(message)
}
