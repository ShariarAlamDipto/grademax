// Email normalisation for fraud checks only (never used to send mail).

const GMAIL = new Set(["gmail.com", "googlemail.com"])

// Throwaway-mailbox providers. Not exhaustive: it stops the lazy cases, the
// velocity holds and monthly caps bound the rest.
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "sharklasers.com",
  "grr.la", "10minutemail.com", "10minutemail.net", "tempmail.com", "temp-mail.org", "temp-mail.io",
  "tempmail.net", "throwawaymail.com", "yopmail.com", "yopmail.net", "yopmail.fr", "getnada.com",
  "nada.email", "trashmail.com", "trashmail.net", "dispostable.com", "fakeinbox.com", "maildrop.cc",
  "mintemail.com", "mohmal.com", "emailondeck.com", "mailnesia.com", "spamgourmet.com", "burnermail.io",
  "tempail.com", "tempinbox.com", "mytemp.email", "moakt.com", "discard.email", "mailcatch.com",
  "inboxkitten.com", "harakirimail.com", "33mail.com", "anonbox.net", "dropmail.me", "tmpmail.org",
  "tmpmail.net", "mail.tm", "emailfake.com", "fakemail.net", "luxusmail.org", "spambox.us", "trbvm.com",
])

/**
 * The address folded to one canonical form: lower case, "+tag" removed, and dots
 * removed for Gmail. Returns null unless the input is exactly one address.
 */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const value = raw.trim().toLowerCase()
  const parts = value.split("@")
  if (parts.length !== 2) return null
  let [local, domain] = parts
  if (!local || !domain || !domain.includes(".")) return null
  local = local.split("+")[0]
  if (GMAIL.has(domain)) {
    domain = "gmail.com"
    local = local.replace(/\./g, "")
  }
  if (!local) return null
  return `${local}@${domain}`
}

export function isDisposableEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1]
  if (!domain) return false
  const labels = domain.split(".")
  for (let i = 0; i < labels.length - 1; i++) {
    if (DISPOSABLE_DOMAINS.has(labels.slice(i).join("."))) return true
  }
  return false
}

// Big providers where many unrelated students share one domain. Anything else is
// "uncommon": several signups from the same uncommon domain in a day look like
// one person's catch-all mailbox, so they are held for a human to look at.
const MAINSTREAM_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
  "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com", "zoho.com",
])

/** The domain of an address when it is not a mainstream provider, else null. */
export function uncommonDomain(email: string): string | null {
  const domain = email.trim().toLowerCase().split("@")[1]
  if (!domain || MAINSTREAM_DOMAINS.has(domain)) return null
  return domain
}
