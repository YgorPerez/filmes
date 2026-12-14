import { Effect } from 'effect'
import { makeEvidence } from '../../evidence/Evidence.ts'
import {
  watchlistStrength,
  householdListStrength,
  SEEN_STRENGTH,
} from '../../evidence/ruler.ts'
import type { PluralWording } from '../../evidence/wording.ts'
import { FILMES_SOURCE, WATCHLIST_SERVICES } from '../../people/watchlist.ts'
import { text } from '../../sqlite/row.ts'
import { candidatesJson, type Signal } from './Signal.ts'
import { factId } from '../../compat/fact-id.ts'
import { SEEN_AGAINST } from '../../people/rewatch.ts'
import { kindOf } from '../../sqlite/vocabulary.ts'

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

// The Lista da Casa (#502): in a Session of a Casa, each film on the Casa's
// list gets the line "na lista da Casa (Iara pôs)" and the bonus
// `[household_list] weight` on the Regra's score, as a Clima's. It is not
// a Fato and changes nobody's utility: a Já visto still weighs against.

/** The `fato_id` prefix of the line, which the Session keeps apart. */
export const HOUSEHOLD_LIST_TABLE = 'household_list'

export const householdList: Signal = {
  module: 'lista_da_casa',
  forFilm: (round) =>
    Effect.succeed(
      [...(round.householdList ?? [])]
        .filter(([film]) => round.candidates.has(film))
        .map(([filmId, by]) =>
          makeEvidence({
            person: null,
            filmId,
            text: `na lista da Casa (${by} pôs)`,
            source: 'Casa',
            date: round.today,
            strength: householdListStrength(),
            kind: 'metadata',
            factId: factId(HOUSEHOLD_LIST_TABLE, filmId),
            base: round.weights.household_list.weight,
            countsAsFact: false,
          }),
        ),
    ),
}

// Já visto [seen]: the Pessoa already watched the Candidate. A line that
// says so ("já viu", the Cartaz's JÁ VI), always strong, that weighs
// nothing (#996): the utility leaves it out, and "Só filmes que ninguém
// viu" (`unseen`, on by default in a Sessão) is what keeps a seen film off
// the list (`recomendacao/sinais/ja_visto.py` weighed it against).
//
// Reads the `ja_vistos` view, the same as the "sem Já visto" Restrição:
// every Nota of the Pessoa and the `ja_visto` rows (Feedback, watched
// imports and history), but a film she would rewatch (`people/rewatch.ts`).
// One Evidence per film: the latest record.

/** A Já visto's line, and its plural. */
export const SEEN_PLURAL: PluralWording = {
  one: 'já viu',
  many: 'já viram',
  start: true,
}

const SEEN_LATEST = `
SELECT filme_id, fato_id, tipo, data, fonte FROM (
    SELECT *, row_number() OVER (PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    FROM ${SEEN_AGAINST} WHERE pessoa = ?
) WHERE ordem = 1 ORDER BY filme_id
`

export const seen: Signal = {
  module: 'ja_visto',
  forPerson: (round, person) =>
    Effect.map(round.db.all(SEEN_LATEST, person), (rows) =>
      rows
        .filter((row) => round.candidates.has(text(row, 'filme_id')))
        .map((row) =>
          makeEvidence({
            person,
            filmId: text(row, 'filme_id'),
            text: SEEN_PLURAL.one,
            source: text(row, 'fonte'),
            date: text(row, 'data'),
            strength: SEEN_STRENGTH,
            kind: kindOf(text(row, 'tipo')),
            factId: text(row, 'fato_id'),
            base: 0,
            seen: true,
          }),
        ),
    ),
}
