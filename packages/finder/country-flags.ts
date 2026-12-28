// A country's flag by the code the engine gives (#4516), for the site, the phone and the TV: a drawing of
// `frontend/public/flags/`, or the country's code where there is none. The five flags of the languages are another set
// (language-flags.ts).

/** What a country is drawn as. `code` is what stands in for the flag, also
 * when the picture fails to load. */
export type CountryMark = { code: string; flag?: string }

/** The countries and areas that fly the flag of another name in the set. */
const SAME: Readonly<Record<string, string>> = {
  VDVN: 'VN',
  XEU: 'EU',
  XI: 'GB-NIR',
  XWG: 'DE',
}

/** `US` is its flag, `SUHH` is SU, `XWW` is XWW. */
export function countryMark(code: string): CountryMark {
  const flag = SAME[code] ?? (/^[A-Z]{2}$/.test(code) ? code : undefined)
  return {
    // The four letters of a country that is gone start with its old code.
    code: code.length === 4 ? code.slice(0, 2) : code,
    ...(flag && { flag }),
  }
}
