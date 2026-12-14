// The group-or-alone bonus: a film line by the Session's size
// (`recomendacao/sinais/grupo.py`). With 2 or more Presentes, a Candidate
// with a "group" tag (`group_alone.toml`) gets "para ver em grupo"; with one,
// one with an "alone" tag gets "para ver sozinho". Only a bonus: the film of
// the other axis loses nothing. One line per film, the strongest
// (`tags.ts`). The weight is `[group]`.

import { Effect, Schema } from 'effect'
import { Environment } from '../../runtime/Environment.ts'
import { type Signal, type Round, candidatesJson } from './Signal.ts'
import { strongest } from './tags.ts'
import { factId, pyInt } from '../../compat/fact-id.ts'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import {
  groupEraStrength,
  groupPickStrength,
  recentSwapStrength,
} from '../../evidence/ruler.ts'
import { num, numOrNull, text } from '../../sqlite/row.ts'
import { filmText, groupPickText } from '../../evidence/wording.ts'
import { neighborEvidence } from './neighbors.ts'
import { displayTitleSql } from '../../catalog/title.ts'
import { pyStrValue, type YamlMapping } from '../../data/yaml.ts'
import { readSession, sessionIds } from '../../sessions/file.ts'
import { everyAttendee, explicitSwapsOf } from '../../sessions/history.ts'

const GroupAloneToml = Schema.Struct({
  group: Schema.optionalKey(Schema.Array(Schema.String)),
  alone: Schema.optionalKey(Schema.Array(Schema.String)),
})

export const group: Signal = {
  module: 'grupo',
  forFilm: (round) =>
    Effect.gen(function* () {
      const axes = yield* (yield* Environment).readConfig(
        'group_alone',
        GroupAloneToml,
      )
      const inGroup = round.attendees.length > 1
      const tags = (inGroup ? axes.group : axes.alone) ?? []
      return yield* strongest(
        round,
        inGroup ? 'para ver em grupo' : 'para ver sozinho',
        tags.map((tag) => tag.toLowerCase()),
        [],
        round.weights.group.weight,
      )
    }),
}

// Época do grupo (#536): a film older than what the Presentes usually see
// loses `[era] weight` from the Regra's score, with the line "mais antigo
// do que o grupo costuma ver". The floor is the `percentile` of the years
// of the films they have a Nota or a Já visto for, pooled (each film once);
// with fewer than `min_films` of them it is `default_floor`. A film line
// about no one: never removes the film and is not a Fact. A request that
// speaks of the year (a year Restrição, or the Novo ↔ Clássico slider of
// map #455) replaces it: the round then has `yearAsked`.

/** The `fato_id` prefix of the line. */
const GROUP_ERA_TABLE = 'epoca_do_grupo'

const TEXT = 'mais antigo do que o grupo costuma ver'

/** The release years of the films the Presentes have seen, oldest first. */
const yearsSeen = (round: Round) =>
  Effect.map(
    round.db.all(
      `SELECT f.ano FROM filmes f
        WHERE f.ano IS NOT NULL
          AND f.id IN (SELECT filme_id FROM ja_vistos
                        WHERE pessoa IN (SELECT value FROM json_each(?)))
        ORDER BY f.ano`,
      JSON.stringify(round.attendees),
    ),
    (rows) => rows.map((row) => num(row, 'ano')),
  )

/** The year a film must reach not to lose the penalty. */
const eraFloor = (round: Round) =>
  Effect.map(yearsSeen(round), (years) => {
    const { percentile, min_films, default_floor } = round.weights.era
    if (years.length < min_films) return default_floor
    return years[Math.floor(percentile * (years.length - 1))] ?? default_floor
  })

export const groupEra: Signal = {
  module: 'epoca_do_grupo',
  forFilm: (round) =>
    Effect.gen(function* () {
      const { weight } = round.weights.era
      if (!weight || round.yearAsked || round.candidates.size === 0) return []
      const floor = yield* eraFloor(round)
      return [...round.candidates.values()]
        .filter((film) => film.year !== null && film.year < floor)
        .map((film) =>
          makeEvidence({
            person: null,
            filmId: film.id,
            text: TEXT,
            source: null,
            date: round.today,
            strength: groupEraStrength(),
            kind: 'metadata',
            factId: factId(GROUP_ERA_TABLE, film.id, pyInt(floor)),
            base: -weight,
            countsAsFact: false,
          }),
        )
    }),
}

// Escolha de grupo [group pick] → MovieLens neighbour → Candidate (#415).
//
// Each film of a group the Pessoa picked on the Link da Sessão is a seed of
// the MovieLens neighbourhood, like a Nota in her favour
// (`neighbors.ts`), but weak (`groupPickStrength`): she said the group is
// most like her, not that she saw or liked the film. For each neighbour Y
// of a group's film X that is a Candidate, one review Evidence: "escolheu o
// grupo de Up, Amélie e A Vida É Bela; das 3.104 pessoas que deram 8 ou
// mais a Up (2009), 64% fizeram o mesmo com este". No Decaimento: a pick is
// no Nota.
//
// A film she has a Nota for seeds through her Nota instead; a film in two
// of her picks seeds once, by the latest.

/** Each pick's films, with their titles, in order. */
const PICKS = `
SELECT e.fato_id, e.filme_id, e.ordem, COALESCE(${displayTitleSql('f')}, e.filme_id) AS titulo, f.ano
FROM escolhas_de_grupo e LEFT JOIN filmes f ON f.id = e.filme_id
WHERE e.pessoa = ?
ORDER BY e.data DESC, e.fato_id, e.ordem
`

/** The neighbours of the seed films that are Candidates. */
const NEIGHBORS = `
SELECT v.filme_id AS semente, v.vizinho_id AS candidato, v.fato_id, v.base, v.ambos, v.fonte, v.data,
       a.avaliacoes, a.altas
FROM vizinhos v
LEFT JOIN altas_movielens a ON a.filme_id = v.vizinho_id
WHERE v.filme_id IN (SELECT value FROM json_each(?1))
  AND +v.vizinho_id IN (SELECT value FROM json_each(?2))
ORDER BY v.vizinho_id, v.fato_id
`

interface Seed {
  /** The group's films' titles, for the line. */
  readonly titles: ReadonlyArray<string>
  /** The seed film, with its year. */
  readonly film: string
}

export const groupPick: Signal = {
  module: 'escolha_de_grupo',
  forPerson: (round, person) =>
    Effect.gen(function* () {
      const rows = yield* round.db.all(PICKS, person)
      if (rows.length === 0) return []
      const rated = new Set(
        (yield* round.db.all(
          'SELECT filme_id FROM notas_vigentes WHERE pessoa = ?',
          person,
        )).map((row) => text(row, 'filme_id')),
      )
      const titles = new Map<string, string[]>()
      for (const row of rows) {
        const id = text(row, 'fato_id')
        titles.set(id, [...(titles.get(id) ?? []), text(row, 'titulo')])
      }
      // The latest pick of each film, as the rows come.
      const seeds = new Map<string, Seed>()
      for (const row of rows) {
        const film = text(row, 'filme_id')
        if (rated.has(film) || seeds.has(film)) continue
        seeds.set(film, {
          titles: titles.get(text(row, 'fato_id'))!,
          film: filmText(text(row, 'titulo'), numOrNull(row, 'ano')),
        })
      }
      const neighbors = yield* round.db.all(
        NEIGHBORS,
        JSON.stringify([...seeds.keys()]),
        candidatesJson(round),
      )
      return neighbors.flatMap((row) => {
        const seed = seeds.get(text(row, 'semente'))!
        return neighborEvidence(
          round,
          person,
          row,
          groupPickStrength(),
          (base, both) => groupPickText(seed.titles, seed.film, base, both),
        )
      })
    }),
}

// Trocado recente (#522): a film the Dono or a Presente swapped by choice
// in another Session of the last `[recent_swaps] days`, with one of
// today's Presentes there, loses `weight` from the Regra's score per such
// Session, up to `max_sessions`. A film line about no one, as the IMDb
// rating's: it never removes the film and is not a Fact. A deleted Session
// does not count, nor the swap of a film some Presente of that Session saw
// since it opened (`trocar: já vi`).

/** The `fato_id` prefix of the line. */
export const RECENT_SWAPS_TABLE = 'trocado_recente'

const DAY = 86_400_000

const withinDays = (date: string, today: string, days: number): boolean => {
  const age = (Date.parse(today) - Date.parse(date)) / DAY
  return Number.isFinite(age) && age >= 0 && age <= days
}

/** The Session's films Trocados by choice among the round's Candidates,
 * when it is recent and shares a Presente with today. */
const swapsOf = (round: Round, front: YamlMapping) =>
  Effect.gen(function* () {
    const date = pyStrValue(front.get('date') ?? null)
    const { days } = round.weights.recent_swaps
    const attendees = [...everyAttendee(front)]
    if (
      !withinDays(date, round.today, days) ||
      !attendees.some((p) => round.attendees.includes(p))
    )
      return []
    const swaps = [...explicitSwapsOf(front)].filter((id) =>
      round.candidates.has(id),
    )
    if (swaps.length === 0) return []
    const seen = yield* round.db.all(
      `SELECT DISTINCT filme_id FROM ja_vistos
        WHERE pessoa IN (SELECT value FROM json_each(?))
          AND filme_id IN (SELECT value FROM json_each(?))
          AND data >= ?`,
      JSON.stringify(attendees),
      JSON.stringify(swaps),
      date,
    )
    const seenIds = new Set(seen.map((row) => text(row, 'filme_id')))
    return swaps.filter((id) => !seenIds.has(id)).map((id) => ({ id, date }))
  })

/** Film → how many recent Sessions Trocaram it, and the latest date. */
const recentSwapCounts = (round: Round) =>
  Effect.gen(function* () {
    const counts = new Map<string, { sessions: number; date: string }>()
    const ids = yield* sessionIds.pipe(Effect.orElseSucceed(() => []))
    for (const id of ids) {
      if (id === round.session) continue
      const session = yield* readSession(id).pipe(
        Effect.orElseSucceed(() => null),
      )
      if (session === null) continue
      for (const swap of yield* swapsOf(round, session.frontmatter)) {
        const before = counts.get(swap.id)
        counts.set(swap.id, {
          sessions: (before?.sessions ?? 0) + 1,
          date:
            before !== undefined && before.date > swap.date
              ? before.date
              : swap.date,
        })
      }
    }
    return counts
  })

const sessionsText = (n: number) =>
  n === 1 ? 'trocado em 1 Sessão recente' : `trocado em ${n} Sessões recentes`

export const recentSwaps: Signal = {
  module: 'trocado_recente',
  forFilm: (round) =>
    Effect.gen(function* () {
      const { weight, max_sessions } = round.weights.recent_swaps
      if (!weight || round.candidates.size === 0) return []
      const out: Evidence[] = []
      for (const [filmId, { sessions, date }] of yield* recentSwapCounts(round))
        out.push(
          makeEvidence({
            person: null,
            filmId,
            text: sessionsText(sessions),
            source: null,
            date,
            strength: recentSwapStrength(),
            kind: 'metadata',
            factId: factId(RECENT_SWAPS_TABLE, filmId, date),
            base: -weight * Math.min(sessions, max_sessions),
            countsAsFact: false,
          }),
        )
      return out
    }),
}
