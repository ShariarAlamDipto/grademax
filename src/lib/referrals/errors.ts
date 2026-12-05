// The referral tables arrive with migration 50. Until it is applied the program
// reports "not switched on" instead of a database error.
export function isMissingReferralSchema(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  const message = error.message ?? ""
  return error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202" ||
    /referral_profiles|referrals|ambassador_applications|referral_record/.test(message) && /does not exist|schema cache|could not find/i.test(message)
}

export const NOT_SWITCHED_ON = "The referral program is not switched on yet."
