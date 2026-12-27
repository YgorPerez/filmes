import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { countryMark } from './country-flags.ts'

const FILES = new Set(
  readdirSync(new URL('../../frontend/public/flags/', import.meta.url)),
)

/** ISO 3166-1, as of 2026: what TMDB and IMDb name today's countries by. */
const TODAY =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(
    ' ',
  )

await test('every country of today has a flag in the set, and so do Kosovo and the areas with one', () => {
  assert.equal(TODAY.length, 249)
  const flags = [...TODAY, 'XK', 'XI', 'XEU'].map(
    (code) => [code, countryMark(code).flag] as const,
  )
  assert.deepEqual(
    flags.filter(([, flag]) => !FILES.has(`${flag}.svg`)),
    [],
  )
})

await test('a country that is gone has the flag it shares with one of today, or its code', () => {
  // The same flag as today's Germany and Vietnam.
  assert.deepEqual(countryMark('XWG'), { code: 'XWG', flag: 'DE' })
  assert.deepEqual(countryMark('VDVN'), { code: 'VD', flag: 'VN' })
  assert.deepEqual(
    ['SUHH', 'CSHH', 'CSXX', 'DDDE', 'YUCS', 'BUMM', 'ZRCD', 'ANHH'].map(
      countryMark,
    ),
    ['SU', 'CS', 'CS', 'DD', 'YU', 'BU', 'ZR', 'AN'].map((code) => ({ code })),
  )
})

await test('an area that is no country has its code', () => {
  for (const code of ['XWW', 'XAS', 'XAU', 'XKO', 'XNA', 'XSA'])
    assert.deepEqual(countryMark(code), { code })
})
