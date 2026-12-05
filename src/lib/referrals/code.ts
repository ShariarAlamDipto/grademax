// Referral codes: 8 characters, no 0/1/I/O, so they survive being read aloud or
// copied from a screenshot. 32^8 is about 1.1e12 codes: not guessable or countable.

export const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
const CODE_LENGTH = 8
const CODE_RE = /^[2-9A-HJ-NP-Z]{8}$/

/** `randomInt(n)` must return an integer in [0, n). Use crypto.randomInt in production. */
export function generateReferralCode(randomInt: (max: number) => number): string {
  let code = ""
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return code
}

/** A well-formed code in canonical (upper-case) form, or null. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const code = raw.trim().toUpperCase()
  return CODE_RE.test(code) ? code : null
}
