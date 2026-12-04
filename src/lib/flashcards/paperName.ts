const SESSIONS: Record<string, string> = { jan: "January", "may-jun": "June", "oct-nov": "November" }

export interface PaperName {
  year: string
  text: string
}

/** '2022_may-jun_P1R' -> { year: '2022', text: 'June 2022 · Paper 1R' } ('1P'/'P2PR' styles too). */
export function paperName(paperKey: string): PaperName {
  const [year = "", session = "", component = ""] = paperKey.split("_")
  const m = component.match(/^P?(\d)P?(R?)/)
  const paper = m ? `${m[1]}${m[2]}` : component
  return { year, text: `${SESSIONS[session] ?? session} ${year} · Paper ${paper}`.trim() }
}
