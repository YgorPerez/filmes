// A country as a title's releases and other titles say it (#4516): one code and one name, whichever source named it.
// The code is ISO 3166-1's two letters. A country that is gone has ISO 3166-3's four (`SUHH`), since two of them were
// `CS`, and IMDb's own areas keep its three (`XWW`). `packages/finder/country-flags.ts` finds the flag by it.

import { COUNTRY_ITEMS } from './country-items.ts'

export interface Country {
  readonly code: string
  /** In Portuguese. */
  readonly name: string
}

/** The other codes of one country: TMDB's for those that are gone, two of
 * IMDb's, and ISO's for a country that only changed its name. */
const SAME: Readonly<Record<string, string>> = {
  AN: 'ANHH',
  BU: 'BUMM',
  CS: 'CSXX',
  SU: 'SUHH',
  TP: 'TL',
  XC: 'CSHH',
  XG: 'DDDE',
  XKV: 'XK',
  XYU: 'YUCS',
  YU: 'YUCS',
  ZR: 'ZRCD',
}

/** The ones that are not today's ISO countries, and the two whose name has
 * a comma. */
const NAMES: Readonly<Record<string, string>> = {
  ANHH: 'Antilhas Holandesas',
  BUMM: 'Birmânia',
  CSHH: 'Tchecoslováquia',
  CSXX: 'Sérvia e Montenegro',
  DDDE: 'Alemanha Oriental',
  HK: 'Hong Kong',
  MO: 'Macau',
  SUHH: 'União Soviética',
  VDVN: 'Vietnã do Norte',
  XAS: 'Ásia',
  XAU: 'Australásia',
  XEU: 'Europa',
  XI: 'Irlanda do Norte',
  XKO: 'Coreia',
  XNA: 'América do Norte',
  XSA: 'América do Sul',
  XWG: 'Alemanha Ocidental',
  XWW: 'Mundial',
  YUCS: 'Iugoslávia',
  ZRCD: 'Zaire',
}

const regions = new Intl.DisplayNames('pt-BR', {
  type: 'region',
  fallback: 'none',
})

/** The country of a TMDB or an IMDb code; undefined for a code nobody
 * explains. */
export const countryOf = (given: string): Country | undefined => {
  const code = SAME[given] ?? given
  const name =
    NAMES[code] ?? (/^[A-Z]{2}$/.test(code) ? regions.of(code) : undefined)
  return name === undefined ? undefined : { code, name }
}

/** The country a Wikidata item is (#4524); undefined for one with no code. */
export const countryOfItem = (item: string): Country | undefined => {
  const code = COUNTRY_ITEMS[item]
  return code === undefined ? undefined : countryOf(code)
}
