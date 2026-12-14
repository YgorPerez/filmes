import { Effect, Schema } from 'effect'
import {
  makeReader,
  scan,
  type Claim,
  type ReadFields,
  type ReadingContext,
} from '../reader.ts'
import { phrasesOf, type Phrase, type Words } from '../words.ts'
import {
  minRatingLabel,
  validMinRating,
} from '../../recommendation/constraints/imdb.ts'
import {
  durationModule,
  minDurationModule,
} from '../../recommendation/constraints/duration.ts'
import { durationText } from '../../evidence/wording.ts'
import { yearModule } from '../../recommendation/constraints/catalog.ts'

// How many films: "5 filmes", "três opções", "só 3". "Um filme", with the
// number in words, is an article, not a count.

const DIGITS = /^\d+$/u

const countClaim = (start: number, end: number, count: number): Claim => ({
  start,
  end,
  found: {
    request: { count },
    label: count === 1 ? '1 filme' : `${count} filmes`,
  },
})

export const countReader = makeReader({
  field: 'count',
  section: 'count',
  vocabulary: Schema.Struct({
    films: Schema.Array(Schema.String),
    only: Schema.Array(Schema.String),
  }),
  read: (words, vocabulary) => {
    const films = phrasesOf(vocabulary.films)
    const only = phrasesOf(vocabulary.only)
    return Effect.succeed(
      scan(words, (i) => {
        const prefix = words.longest(i, only)
        const at = i + prefix
        const count = words.number(at)
        if (count === undefined || count < 1 || !words.span(i, at + 1))
          return undefined
        const noun = words.longest(at + 1, films)
        if (prefix > 0) return countClaim(i, at + 1 + noun, count)
        return noun > 0 && (count > 1 || DIGITS.test(words.key(at)))
          ? countClaim(i, at + 1 + noun, count)
          : undefined
      }),
    )
  },
})

// The lowest IMDb rating (#648): "nota 8 ou mais", "nota acima de 7,5",
// "bem avaliado". The number needs "nota" before it, so "8 filmes" stays
// a count; one off the Restrição's steps (7 to 9,5, by 0,5) is not read.
// "muito conhecido" is the Clima of popularity, not this.

const RatingVocabulary = Schema.Struct({
  before: Schema.Array(Schema.String),
  between: Schema.Array(Schema.String),
  after: Schema.Array(Schema.String),
  good: Schema.Array(Schema.String),
  good_rating: Schema.Finite,
})

const NUMBER = /^\d+(?:\.\d+)?$/u

const minRatingClaim = (start: number, end: number, rating: number): Claim => ({
  start,
  end,
  found: {
    request: { minRating: rating },
    label: minRatingLabel(rating),
  },
})

/** Where the phrases of `after` that follow `i` end, each at most once. */
const afterAll = (
  words: Words,
  i: number,
  after: ReadonlyArray<Phrase>,
): number => {
  let end = i
  for (let step = 0; step < 2; step += 1) end += words.longest(end, after)
  return end
}

export const minRatingReader = makeReader({
  field: 'minRating',
  section: 'min_rating',
  vocabulary: RatingVocabulary,
  read: (words, vocabulary) => {
    const before = phrasesOf(vocabulary.before)
    const between = phrasesOf(vocabulary.between)
    const after = phrasesOf(vocabulary.after)
    const good = phrasesOf(vocabulary.good)

    /** "nota acima de 7,5 ou mais" from `i`. */
    const rated = (i: number): Claim | undefined => {
      const lead = words.longest(i, before)
      if (lead === 0) return undefined
      const at = i + lead + words.longest(i + lead, between)
      const key = words.key(at)
      const rating = NUMBER.test(key) ? Number(key) : undefined
      if (rating === undefined || !validMinRating(rating)) return undefined
      const end = afterAll(words, at + 1, after)
      return words.span(i, end) ? minRatingClaim(i, end, rating) : undefined
    }

    return Effect.succeed(
      scan(words, (i) => {
        const fixed = words.longest(i, good)
        return fixed > 0
          ? minRatingClaim(i, i + fixed, vocabulary.good_rating)
          : rated(i)
      }),
    )
  },
})

// How long a film may last: "até 2h", "no máximo 90 minutos", "uma hora e
// meia", "curto" set the maximum; "umas 2h30" is about that, the time and a
// quarter of an hour more (#540); "pelo menos 2h", "nada curto", "filme
// longo" set the minimum, the Duração mínima (#540); "entre 1h30 e 2h"
// sets both. "nada muito longo" is the long film denied, a maximum (#1072).
// A time said ("até 1h45") takes the words of a vague phrase for the same
// end ("mais curto") without an item of its own (#1072). "2h", "1h30" and
// "90min" are one word each.

const DurationVocabulary = Schema.Struct({
  before: Schema.Array(Schema.String),
  hours: Schema.Array(Schema.String),
  minutes: Schema.Array(Schema.String),
  half: Schema.Array(Schema.String),
  short: Schema.Array(Schema.String),
  short_minutes: Schema.Int,
  about: Schema.Array(Schema.String),
  about_minutes: Schema.Int,
  at_least: Schema.Array(Schema.String),
  between: Schema.Array(Schema.String),
  and: Schema.Array(Schema.String),
  long: Schema.Array(Schema.String),
  wanting: Schema.Array(Schema.String),
  long_minutes: Schema.Int,
  not_long_minutes: Schema.Int,
})

type DurationVocabulary = typeof DurationVocabulary.Type

/** The vocabulary's phrases, matched as keys. */
interface Tables {
  readonly before: Phrase[]
  readonly hours: Phrase[]
  readonly minutes: Phrase[]
  readonly half: Phrase[]
  readonly short: Phrase[]
  readonly about: Phrase[]
  readonly atLeast: Phrase[]
  readonly between: Phrase[]
  readonly and: Phrase[]
  readonly long: Phrase[]
  readonly wanting: ReadonlySet<string>
}

const tablesOf = (v: DurationVocabulary): Tables => ({
  before: phrasesOf(v.before),
  hours: phrasesOf(v.hours),
  minutes: phrasesOf(v.minutes),
  half: phrasesOf(v.half),
  short: phrasesOf(v.short),
  about: phrasesOf(v.about),
  atLeast: phrasesOf(v.at_least),
  between: phrasesOf(v.between),
  and: phrasesOf(v.and),
  long: phrasesOf(v.long),
  wanting: new Set(phrasesOf(v.wanting).map((p) => p.join(' '))),
})

/** "2h", "2h30", "1h30min". */
const HOURS_WORD = /^(\d+)h(\d*)(?:min)?$/u
/** "90min". */
const MINUTES_WORD = /^(\d+)min$/u

interface Time {
  readonly minutes: number
  readonly end: number
}

const labelOf = (request: ReadFields): string => {
  const { minDuration: min, maxDuration: max } = request
  if (min !== undefined && max !== undefined)
    return `de ${durationText(min)} a ${durationText(max)}`
  return min !== undefined
    ? minDurationModule.label({ name: 'min_duration', min_minutes: min })
    : durationModule.label({ name: 'duration', max_minutes: max })
}

/** A claim, and whether it came from a phrase with no time in it. */
interface DurationClaim {
  readonly claim: Claim
  readonly vague: boolean
}

const durationClaim = (
  start: number,
  end: number,
  request: ReadFields,
  vague = false,
): DurationClaim => ({
  claim: { start, end, found: { request, label: labelOf(request) } },
  vague,
})

/** The time written in one word or two ("2h", "2 horas"), before "e meia". */
const plainTime = (w: Words, i: number, t: Tables) => {
  const word = w.key(i)
  const inHours = HOURS_WORD.exec(word)
  if (inHours)
    return {
      minutes: Number(inHours[1]) * 60 + Number(inHours[2] || 0),
      end: i + 1,
      hours: inHours[2] === '',
    }
  const inMinutes = MINUTES_WORD.exec(word)
  if (inMinutes)
    return { minutes: Number(inMinutes[1]), end: i + 1, hours: false }
  const n = w.number(i)
  if (n === undefined) return undefined
  const h = w.longest(i + 1, t.hours)
  if (h > 0) return { minutes: n * 60, end: i + 1 + h, hours: true }
  const m = w.longest(i + 1, t.minutes)
  return m > 0 ? { minutes: n, end: i + 1 + m, hours: false } : undefined
}

/** The time at `i`: its minutes and the word after it. */
const timeAt = (w: Words, i: number, t: Tables): Time | undefined => {
  const found = plainTime(w, i, t)
  if (found === undefined || !w.span(i, found.end)) return undefined
  const halfHour = found.hours ? w.longest(found.end, t.half) : 0
  const time = {
    minutes: found.minutes + (halfHour > 0 ? 30 : 0),
    end: found.end + halfHour,
  }
  return time.minutes > 0 ? time : undefined
}

/** A time at `i` after one of `prefixes`. */
const timeAfter = (
  w: Words,
  i: number,
  prefixes: ReadonlyArray<Phrase>,
  t: Tables,
): Time | undefined => {
  const prefix = w.longest(i, prefixes)
  if (prefix === 0) return undefined
  const time = timeAt(w, i + prefix, t)
  return time && w.span(i, time.end) ? time : undefined
}

/** "entre 1h30 e 2h". */
const range = (w: Words, i: number, t: Tables): DurationClaim | undefined => {
  const from = timeAfter(w, i, t.between, t)
  const to = from && timeAfter(w, from.end, t.and, t)
  if (!from || !to || !w.span(i, to.end)) return undefined
  return durationClaim(i, to.end, {
    minDuration: Math.min(from.minutes, to.minutes),
    maxDuration: Math.max(from.minutes, to.minutes),
  })
}

/** A negation at `i` and then one of `denied` in its clause ("nada
 * curto", "não estou afim de ver filme curto", "nada muito longo"), with
 * only words that join the others or of wanting between them: the word
 * after it. */
const denial = (
  w: Words,
  i: number,
  denied: ReadonlyArray<Phrase>,
  t: Tables,
  context: ReadingContext,
): number | undefined => {
  const negation = w.longest(i, context.negations)
  if (negation === 0) return undefined
  let at = i + negation
  const between = (key: string) =>
    context.fillers.has(key) || t.wanting.has(key)
  while (
    w.clause(at) === w.clause(i) &&
    w.longest(at, denied) === 0 &&
    between(w.key(at))
  )
    at += 1
  const found = w.clause(at) === w.clause(i) ? w.longest(at, denied) : 0
  return found > 0 && w.span(i, at + found) ? at + found : undefined
}

/** The minimum: "pelo menos 2h", "filme longo", "nada curto". */
const minimum = (
  w: Words,
  i: number,
  t: Tables,
  v: DurationVocabulary,
  context: ReadingContext,
): DurationClaim | undefined => {
  const time = timeAfter(w, i, t.atLeast, t)
  if (time) return durationClaim(i, time.end, { minDuration: time.minutes })
  const long = w.longest(i, t.long)
  const end = long > 0 ? i + long : denial(w, i, t.short, t, context)
  return end === undefined
    ? undefined
    : durationClaim(i, end, { minDuration: v.long_minutes }, true)
}

/** The maximum: "até 2h", "umas 2h30", "curto", "nada muito longo". */
const maximum = (
  w: Words,
  i: number,
  t: Tables,
  v: DurationVocabulary,
  context: ReadingContext,
): DurationClaim | undefined => {
  const short = w.longest(i, t.short)
  if (short > 0)
    return durationClaim(i, i + short, { maxDuration: v.short_minutes }, true)
  const notLong = denial(w, i, t.long, t, context)
  if (notLong !== undefined)
    return durationClaim(i, notLong, { maxDuration: v.not_long_minutes }, true)
  const about = timeAfter(w, i, t.about, t)
  if (about)
    return durationClaim(i, about.end, {
      maxDuration: about.minutes + v.about_minutes,
    })
  const prefix = w.longest(i, t.before)
  const time = timeAt(w, i + prefix, t)
  return time && w.span(i, time.end)
    ? durationClaim(i, time.end, { maxDuration: time.minutes })
    : undefined
}

/** The claims, a vague one taken by a time said for the same end: its
 * words stay read, with no item ("algo mais curto, até 1h45" is "até
 * 1h45"). */
const settled = (
  claims: ReadonlyArray<DurationClaim>,
): ReadonlyArray<Claim> => {
  const said = (key: 'maxDuration' | 'minDuration') =>
    claims.some(
      ({ claim: { found }, vague }) =>
        !vague && 'request' in found && found.request[key] !== undefined,
    )
  const taken = (found: Claim['found']) =>
    'request' in found &&
    ((found.request.maxDuration !== undefined && said('maxDuration')) ||
      (found.request.minDuration !== undefined && said('minDuration')))
  return claims.map(({ claim, vague }) =>
    vague && taken(claim.found) ? { ...claim, silent: true } : claim,
  )
}

export const durationReader = makeReader({
  field: 'duration',
  section: 'duration',
  vocabulary: DurationVocabulary,
  read: (words, vocabulary, context) => {
    const tables = tablesOf(vocabulary)
    const claims: DurationClaim[] = []
    scan(words, (i) => {
      const found =
        range(words, i, tables) ??
        minimum(words, i, tables, vocabulary, context) ??
        maximum(words, i, tables, vocabulary, context)
      if (found) claims.push(found)
      return found?.claim
    })
    return Effect.succeed(settled(claims))
  },
})

// The release years: "dos anos 90", "depois de 2010", "a partir de 2010",
// "antes de 1980", "até 2015", "entre 1990 e 2000". "Depois" and "antes"
// leave the year out: "depois de 2010" is from 2011.

const YearVocabulary = Schema.Struct({
  decade: Schema.Array(Schema.String),
  after: Schema.Array(Schema.String),
  since: Schema.Array(Schema.String),
  before: Schema.Array(Schema.String),
  until: Schema.Array(Schema.String),
  between: Schema.Array(Schema.String),
  and: Schema.Array(Schema.String),
})

/** The phrases of one end of the range, which end it sets, and what it
 * adds to the year it names. */
const BOUNDS = [
  { kind: 'after', end: 'since', offset: 1 },
  { kind: 'since', end: 'since', offset: 0 },
  { kind: 'before', end: 'until', offset: -1 },
  { kind: 'until', end: 'until', offset: 0 },
] as const

const YEAR = /^\d{4}$/u
const DECADE = /^(?:\d0|\d{3}0)$/u

const yearAt = (words: Words, i: number): number | undefined =>
  words.free(i) && YEAR.test(words.key(i)) ? Number(words.key(i)) : undefined

/** "90" is 1990, "00" and "10" are 2000 and 2010, "1970" is 1970. */
const decadeAt = (words: Words, i: number): number | undefined => {
  const key = words.key(i)
  if (!words.free(i) || !DECADE.test(key)) return undefined
  const n = Number(key)
  if (key.length === 4) return n
  return n <= 10 ? 2000 + n : 1900 + n
}

const yearClaim = (
  start: number,
  end: number,
  since: number | null,
  until: number | null,
): Claim => ({
  start,
  end,
  found: {
    request: {
      ...(since === null ? {} : { since }),
      ...(until === null ? {} : { until }),
    },
    label: yearModule.label({ name: 'year', since, until }),
  },
})

export const yearReader = makeReader({
  field: 'year',
  section: 'year',
  vocabulary: YearVocabulary,
  read: (words, vocabulary) => {
    const phrases = {
      decade: phrasesOf(vocabulary.decade),
      after: phrasesOf(vocabulary.after),
      since: phrasesOf(vocabulary.since),
      before: phrasesOf(vocabulary.before),
      until: phrasesOf(vocabulary.until),
      between: phrasesOf(vocabulary.between),
      and: phrasesOf(vocabulary.and),
    }
    /** The year a phrase of `kind` at `i` names, and the word after it. */
    const yearAfter = (
      i: number,
      kind: keyof typeof phrases,
      read: (words: Words, i: number) => number | undefined = yearAt,
    ) => {
      const length = words.longest(i, phrases[kind])
      const value = length > 0 ? read(words, i + length) : undefined
      return value === undefined || !words.span(i, i + length + 1)
        ? undefined
        : { value, end: i + length + 1 }
    }
    return Effect.succeed(
      scan(words, (i) => {
        const decade = yearAfter(i, 'decade', decadeAt)
        if (decade)
          return yearClaim(i, decade.end, decade.value, decade.value + 9)
        const first = yearAfter(i, 'between')
        const last = first && yearAfter(first.end, 'and')
        if (first && last)
          return yearClaim(
            i,
            last.end,
            Math.min(first.value, last.value),
            Math.max(first.value, last.value),
          )
        for (const { kind, end, offset } of BOUNDS) {
          const bound = yearAfter(i, kind)
          if (bound === undefined) continue
          const year = bound.value + offset
          return end === 'since'
            ? yearClaim(i, bound.end, year, null)
            : yearClaim(i, bound.end, null, year)
        }
        return undefined
      }),
    )
  },
})
