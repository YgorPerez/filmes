import type { OnlyOursChoice, ServiceChoice } from '#/platform/only-ours'

// Services for the stories and tests of Só o que temos (#500): TMDB's
// ids, no logo (no image to fetch).

const service = (id: number, name: string): ServiceChoice => ({
  id,
  name,
  logo: null,
})

export const OFFERED: readonly ServiceChoice[] = [
  service(8, 'Netflix'),
  service(119, 'Amazon Prime Video'),
  service(337, 'Disney+'),
  service(1899, 'Max'),
  service(307, 'Globoplay'),
  service(531, 'Paramount+'),
  { ...service(350, 'Apple TV'), aliases: [2] },
  service(11, 'MUBI'),
]

/** A Casa with Netflix and Max. */
export const FROM_HOUSEHOLD: OnlyOursChoice = {
  household: { name: 'Casa do Bruno', services: [OFFERED[0]!, OFFERED[3]!] },
  offered: OFFERED,
}

/** No Casa with services: the picker. */
export const TO_PICK: OnlyOursChoice = { household: null, offered: OFFERED }
