// The watchlist [watchlist]: a film the Presente put on her Letterboxd,
// Trakt or Simkl (#299) watchlist is a Declarado in her favour, moderate
// (#280); her TV Time list too (#300), and her IMDb Watchlist (#643).
//
// One Evidence per film, the latest entry; the base is `[people]
// statement_weight`, like a Declarado about an entity. A Já visto of the
// film wins (the `ja_vistos` view, the same as the Já visto signal): a film
// she has seen is no longer one she wants to see.
//
// The Lista do filmes (#564), kept in her file, is one more source: "está na
// sua lista do filmes" when she added the film, "está na lista do filmes"
// when someone else did, whose name goes in the Fonte.

import { Effect } from 'effect'
import { makeEvidence } from '../../evidence/Evidence.ts'
import { watchlistStrength } from '../../evidence/ruler.ts'
import type { PluralWording } from '../../evidence/wording.ts'
import { FILMES_SOURCE, WATCHLIST_SERVICES } from '../../people/watchlist.ts'
import { text } from '../../sqlite/row.ts'
import { candidatesJson, type Signal } from './Signal.ts'

const wording = (list: string, at = 'na '): PluralWording => ({
  one: `está ${at}${list}`,
  many: `estão ${at}${list}`,
  start: true,
})

/** Each import's line, by the start of its `fato_id`; another CSV's
 * (#645) names no site. */
const LINE: Readonly<Record<string, PluralWording>> = {
  ...Object.fromEntries(
    Object.entries(WATCHLIST_SERVICES).map(([key, name]) => [
      key,
      wording(`lista do ${name}`),
    ]),
  ),
  csv: wording('numa lista importada', ''),
}

/** The Lista do filmes' lines: she added the film, or someone else did. */
const OWN = wording(`sua lista do ${FILMES_SOURCE}`)
const OTHERS = wording(`lista do ${FILMES_SOURCE}`)

/** The plurals of the watchlist's lines. */
export const WATCHLIST_PLURALS: ReadonlyArray<PluralWording> = [
  ...Object.values(LINE),
  OWN,
  OTHERS,
]

/** The line of a row, by its fato_id and its Fonte. */
const lineOf = (factId: string, source: string): PluralWording | undefined => {
  const start = factId.slice(0, factId.indexOf(':'))
  if (start !== FILMES_SOURCE) return LINE[start]
  return source === FILMES_SOURCE ? OWN : OTHERS
}

/** The entries of the current watchlists (`w`) a Já visto has not taken
 * off: each import replaces its earlier list, and a seen film is no longer
 * wanted. The Restrição `watchlist_only` reads the same (#504). */
export const WANTED = `
    FROM watchlist w
    WHERE NOT EXISTS (
        SELECT 1 FROM ja_vistos j WHERE j.pessoa = w.pessoa AND j.filme_id = w.filme_id)`

// Someone else's entry on the Lista do filmes names her in the Fonte.
const LATEST = `
SELECT filme_id, fato_id, data,
       CASE WHEN p.nome IS NULL THEN fonte ELSE '${FILMES_SOURCE}, por ' || p.nome END AS fonte
FROM (
    SELECT *, row_number() OVER (PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    ${WANTED}
      AND w.pessoa = ?
      AND w.filme_id IN (SELECT value FROM json_each(?))
) LEFT JOIN pessoas p ON fonte = '${FILMES_SOURCE}, por ' || p.slug
WHERE ordem = 1 ORDER BY filme_id
`

export const watchlist: Signal = {
  module: 'watchlist',
  forPerson: (round, person) =>
    Effect.map(round.db.all(LATEST, person, candidatesJson(round)), (rows) =>
      rows.flatMap((row) => {
        const factId = text(row, 'fato_id')
        const line = lineOf(factId, text(row, 'fonte'))
        if (line === undefined) return []
        return [
          makeEvidence({
            person,
            filmId: text(row, 'filme_id'),
            text: line.one,
            source: text(row, 'fonte'),
            date: text(row, 'data'),
            strength: watchlistStrength(),
            kind: 'stated',
            factId,
            base: round.weights.people.statement_weight,
          }),
        ]
      }),
    ),
}
