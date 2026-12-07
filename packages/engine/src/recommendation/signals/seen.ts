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

import { Effect } from 'effect'
import { makeEvidence } from '../../evidence/Evidence.ts'
import { SEEN_STRENGTH } from '../../evidence/ruler.ts'
import { SEEN_AGAINST } from '../../people/rewatch.ts'
import { text } from '../../sqlite/row.ts'
import { kindOf } from '../../sqlite/vocabulary.ts'
import type { PluralWording } from '../../evidence/wording.ts'
import type { Signal } from './Signal.ts'

/** A Já visto's line, and its plural. */
export const SEEN_PLURAL: PluralWording = {
  one: 'já viu',
  many: 'já viram',
  start: true,
}

const LATEST = `
SELECT filme_id, fato_id, tipo, data, fonte FROM (
    SELECT *, row_number() OVER (PARTITION BY filme_id ORDER BY data DESC, fato_id) AS ordem
    FROM ${SEEN_AGAINST} WHERE pessoa = ?
) WHERE ordem = 1 ORDER BY filme_id
`

export const seen: Signal = {
  module: 'ja_visto',
  forPerson: (round, person) =>
    Effect.map(round.db.all(LATEST, person), (rows) =>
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
