import { Effect } from 'effect'
import { roundOf } from '../catalog/film-page.ts'
import {
  contribution,
  type Evidence,
  type SeedKind,
  seedStrength,
} from '../evidence/ruler.ts'
import type { Person } from '../people/Person.ts'
import { individualUtility } from '../recommendation/attributions.ts'
import { catalogFilms } from '../recommendation/candidates.ts'
import {
  candidatesJson,
  NEUTRAL_UTILITY,
  type Round,
  scaleOf,
} from '../recommendation/preferences.ts'
import { attendeeValues } from '../recommendation/prediction-calibration.ts'
import { awards, SIGNALS } from '../recommendation/signals/index.ts'
import { applyVetoes } from '../recommendation/vetoes.ts'
import { kindOf, num, text, textOrNull } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'

// The Selo do cartão [card badge] (#3960): what the TV's focused card says of a title besides its facts, one at most and
// always with a reason. This file alone decides which, in the order of `REASONS`. A title no reason speaks of has none.
//
// It reads only the database: no source is asked, and the Evidence is the recommendation's own, on the titles shown.

export interface CardBadge {
  /** `group` is what the app thinks, drawn in amber; new `episodes` and an
   * `award` are facts. */
  readonly kind: 'episodes' | 'group' | 'award'
  /** In Portuguese, as the card shows it and the screen reader says it. */
  readonly text: string
}

type Viewer = Pick<Person, 'slug' | 'name'>

/** The titles still without a badge, and who is watching. */
interface Asked {
  readonly round: Round
  readonly viewers: ReadonlyArray<Viewer>
  readonly news: ReadonlyMap<string, string>
}

const listed = (names: ReadonlyArray<string>) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

/** The titles `person` gave a Nota against, or said she does not like. */
const dislikedBy = Effect.fnUntraced(function* (round: Round, person: string) {
  const rows = yield* round.db.all(
    `SELECT filme_id, nota, data, tipo, sessao, par_a_par FROM notas_vigentes
      WHERE pessoa = ? AND filme_id IN (SELECT value FROM json_each(?))`,
    person,
    candidatesJson(round),
  )
  return new Set(
    rows
      .filter((row) => {
        const [, direction] = seedStrength(
          kindOf(text(row, 'tipo')) as SeedKind,
          scaleOf(round, person),
          num(row, 'nota'),
          text(row, 'data'),
          round.today,
          {
            fromFeedback: textOrNull(row, 'sessao') !== null,
            pairwise: num(row, 'par_a_par') === 1,
          },
        )
        return direction < 0
      })
      .map((row) => text(row, 'filme_id')),
  )
})

/** Whether her Evidence is for the title: some line speaks for it, and they
 * are not outweighed by those against. */
const speaksFor = (evidence: ReadonlyArray<Evidence>, round: Round) =>
  evidence.some(
    (e) => e.kind !== 'guess' && contribution(e, round.weights) > 0,
  ) && (individualUtility(evidence, round.weights) ?? 0) > NEUTRAL_UTILITY

/** The titles that suit `person`: her Evidence is for them, none of her Vetos
 * takes them and she did not dislike them. */
const suiting = Effect.fnUntraced(function* (round: Round, person: string) {
  const evidence: Evidence[] = []
  for (const signal of SIGNALS)
    if (signal.forPerson) {
      // Each reads all her Notas: the server answers others in between.
      yield* Effect.yieldNow
      evidence.push(...(yield* signal.forPerson(round, person)))
    }
  const { remaining } = yield* applyVetoes(
    round.db,
    [person],
    round.candidates,
    round.weights,
    undefined,
    round.few,
  )
  const disliked = yield* dislikedBy(round, person)
  return new Set(
    [...Map.groupBy(evidence, (e) => e.filmId)]
      .filter(
        ([film, lines]) =>
          remaining.has(film) && !disliked.has(film) && speaksFor(lines, round),
      )
      .map(([film]) => film),
  )
})

/** "Combina com Ana e Teo", in a group: only who the title suits. */
const group = Effect.fnUntraced(function* ({ round, viewers }: Asked) {
  const names = new Map<string, string[]>()
  if (viewers.length > 1)
    for (const { slug, name } of viewers)
      for (const film of yield* suiting(round, slug))
        names.set(film, [...(names.get(film) ?? []), name])
  return new Map(
    [...names].map(([film, who]): [string, CardBadge] => [
      film,
      { kind: 'group', text: `Combina com ${listed(who)}` },
    ]),
  )
})

/** The film's first award line: a win, else a nomination. */
const award = Effect.fnUntraced(function* ({ round }: Asked) {
  const badges = new Map<string, CardBadge>()
  for (const line of yield* awards.forFilm!(round))
    if (!badges.has(line.filmId))
      badges.set(line.filmId, { kind: 'award', text: line.text })
  return badges
})

/** The new Episódios of a Série someone watching follows (#3961). */
const episodes = ({ round, news }: Asked) =>
  Effect.succeed(
    new Map(
      [...news]
        .filter(([film]) => round.candidates.has(film))
        .map(([film, text]): [string, CardBadge] => [
          film,
          { kind: 'episodes', text },
        ]),
    ),
  )

/** Why a card has a badge, the first that speaks of a title winning. */
const REASONS = [episodes, group, award]

/** The badge of each of the titles `ids` for who is watching, by id; `news`
 * is what `newEpisodes` says of them. */
export const cardBadges = Effect.fnUntraced(function* (
  ids: ReadonlyArray<string>,
  viewers: ReadonlyArray<Viewer>,
  news: ReadonlyMap<string, string>,
) {
  const people = viewers.map(({ slug }) => slug)
  const { links } = yield* attendeeValues(people)
  return yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      // Her marks and Evidence are of the entry shown of a work.
      const { shown } = db.releases()
      const films = yield* catalogFilms(
        db,
        [...new Set(ids.map(shown))].toSorted(),
      )
      const round = {
        ...(yield* roundOf(db, films, people)),
        linkWeights: links,
        few: true,
      }
      const badges = new Map<string, CardBadge>()
      for (const reason of REASONS) {
        const candidates = new Map([...films].filter(([id]) => !badges.has(id)))
        const found = yield* reason({
          round: { ...round, candidates },
          viewers,
          news,
        })
        for (const [id, badge] of found) badges.set(id, badge)
      }
      return new Map(
        ids.flatMap((id) => {
          const badge = badges.get(shown(id))
          return badge ? [[id, badge] as const] : []
        }),
      )
    }),
  )
})
