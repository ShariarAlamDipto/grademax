import { createHmac } from "node:crypto"

export type Hasher = (value: string) => string

/** Keyed hash (HMAC-SHA256). A plain hash of an email could be reversed with a dictionary. */
export function makeHasher(secret: string): Hasher {
  if (!secret) throw new Error("referral hash secret is empty")
  return (value: string) => createHmac("sha256", secret).update(value).digest("hex")
}

/** The server's hasher, or null (program fails closed) when the secret is not set. */
export function getReferralHasher(): Hasher | null {
  const secret = process.env.REFERRAL_HASH_SECRET
  if (!secret || secret.length < 16) return null
  return makeHasher(secret)
}
