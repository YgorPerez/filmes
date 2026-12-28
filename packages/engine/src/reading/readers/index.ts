import { Effect, Schema } from 'effect'
import type { PlaceholderServices } from '../../catalog/placeholder-seasons.ts'
import { nameAt, personFound } from '../names.ts'
import {
  makeReader,
  scan,
  type Found,
  type PersonName,
  longestOf,
  Phrases,
  phrasesOf,
  phraseOf,
  type Phrase,
  decodeVocabulary,
  onlyPhrases,
  type ReadingContext,
  type Claim,
  type Reader,
  type Words,
  flagReader,
  type ReadFields,
  type ReadEffect,
} from '../reader.ts'
import {
  childModule,
  onlyMoodLabel,
  noMoodLabel,
  yearModule,
  onlyTagLabel,
  languageModule,
  withPersonLabel,
  tagLabel,
} from '../../recommendation/constraints/filters.ts'
import { readMoods, tagPhrases } from '../../recommendation/preferences.ts'
import {
  type Environment,
  engineError,
  type EngineError,
} from '../../runtime/EngineError.ts'
import {
  panelSliders,
  type PanelStepNumber,
  presets,
} from '../../recommendation/programs.ts'
import {
  minRatingLabel,
  validMinRating,
  durationModule,
  minDurationModule,
  similarModule,
  ONLY_OURS_LABEL,
  unseenModule,
  watchlistOnlyModule,
  noSadModule,
  noSlowModule,
  noViolenceModule,
} from '../../recommendation/constraints/index.ts'
import { durationText } from '../../evidence/wording.ts'
import { listFiltersLabel } from '../../catalog/list-filters.ts'
import { Sqlite, type SqliteError } from '../../sqlite/Sqlite.ts'
import {
  searchCatalog,
  SEARCH_MIN_LENGTH,
  type FilmMatch,
} from '../../catalog/search.ts'
import { searchKey } from '../../catalog/title.ts'
import { personNamed, type NamedPerson } from '../../catalog/person-names.ts'

// Presentes: a Pessoa by slug, name or nickname, and "eu" for the Dono.

const attendee = (person: PersonName): Found => ({
  request: { attendees: [person.slug] },
  label: `Presente: ${person.name}`,
})

const attendeesReader = makeReader({
  field: 'attendees',
  section: 'attendees',
  vocabulary: Schema.Struct({ me: Schema.Array(Schema.String) }),
  read: (words, { me }, context) => {
    const mePhrases = phrasesOf(me)
    return Effect.succeed(
      scan(words, (i) => {
        const length = words.longest(i, mePhrases)
        if (length > 0 && context.owner)
          return { start: i, end: i + length, found: attendee(context.owner) }
        const name = nameAt(words, i, context)
        return (
          name && {
            start: i,
            end: name.end,
            found: personFound(name.people, attendee),
          }
        )
      }),
    )
  },
})

// Casa (#489): a Casa's own name ("Casa do Bruno") or a phrase of `[household]` ("lá em casa") starts the Session
// from the Casa, as its chip on Nova Sessão. The phrase is the Dono's one Casa; when she is in several, it is any
// of them, to pick. Only the Casas she is in read.

/** How a Casa reads on the page. */
const householdLabel = (name: string) => `Casa: ${name}`

/** A phrase of `[household]`: whichever Casa is hers. */
const HERS = null

const householdReader = makeReader({
  field: 'household',
  section: 'household',
  vocabulary: Phrases,
  read: (words, { phrases }, { households }) => {
    if (households.length === 0) return Effect.succeed([])
    const table: Array<readonly [Phrase, string | typeof HERS]> = [
      ...households.map((h) => [phraseOf(h.name), h.slug] as const),
      ...phrasesOf(phrases).map((phrase) => [phrase, HERS] as const),
    ]
    return Effect.succeed(
      scan(words, (i) => {
        const best = longestOf(words, i, table)
        if (best === undefined) return undefined
        const named =
          best.value === HERS
            ? households.length === 1
              ? households[0]
              : undefined
            : households.find((h) => h.slug === best.value)
        return {
          start: i,
          end: i + best.length,
          found:
            named === undefined
              ? {
                  candidates: households.map((h) => ({
                    id: h.slug,
                    label: h.name,
                  })),
                }
              : {
                  request: { household: named.slug },
                  label: householdLabel(named.name),
                },
        }
      }),
    )
  },
})

// Criança: "tem criança de 7", "com uma criança de 7 anos", "com criança" (no age: 0, as `--crianca` with none). An
// age out of 0 to 17 is not read.

const MAX_AGE = 17

const childReader = makeReader({
  field: 'child',
  section: 'child',
  vocabulary: Schema.Struct({
    words: Schema.Array(Schema.String),
    of: Schema.Array(Schema.String),
    years: Schema.Array(Schema.String),
  }),
  read: (words, vocabulary) => {
    const child = phrasesOf(vocabulary.words)
    const of = phrasesOf(vocabulary.of)
    const years = phrasesOf(vocabulary.years)
    return Effect.succeed(
      scan(words, (i) => {
        const length = words.longest(i, child)
        if (length === 0) return undefined
        const at = i + length + words.longest(i + length, of)
        const age = words.span(i, at + 1) ? words.number(at) : undefined
        if (age !== undefined && (age < 0 || age > MAX_AGE)) return undefined
        const end =
          age === undefined ? i + length : at + 1 + words.longest(at + 1, years)
        return {
          start: i,
          end,
          found: {
            request: { child: age ?? 0 },
            label: childModule.label({ name: 'child', age: age ?? 0 }),
          },
        }
      }),
    )
  },
})

// Clima: the names of `moods.toml`, the same as the chips, and their synonyms. A Clima after a negation in its
// clause ("nada de terror", "sem comédia") is never read as that Clima: `noMoodsReader` reads it as the Clima
// turned away (#272). A Clima of popularity has nothing to turn away (#387), so the negation reads as its opposite
// here: "nada muito conhecido" is the Clima desconhecido, "nada desconhecido" conhecido.

/** Whether one of `negations` starts before `i` in its clause. */
const denied = (
  words: Words,
  i: number,
  negations: ReadonlyArray<Phrase>,
): boolean => {
  for (let at = i - 1; at >= 0 && words.clause(at) === words.clause(i); at -= 1)
    if (
      negations.some((phrase) =>
        phrase.every((key, n) => at + n < i && words.key(at + n) === key),
      )
    )
      return true
  return false
}

/** The `[moods]` section: each Clima's synonyms. */
const MoodSynonyms = Schema.Record(Schema.String, Schema.Array(Schema.String))

/** Every phrase that names a Clima (its name and its synonyms), with the
 * Clima's name; a synonym of a name outside `moods.toml` is
 * `invalid_config`. */
const moodTable = (
  synonyms: typeof MoodSynonyms.Type,
): Effect.Effect<Array<readonly [Phrase, string]>, EngineError, Environment> =>
  Effect.gen(function* () {
    const moods = new Map(
      (yield* readMoods).map((mood) => [
        phraseOf(mood.name).join(' '),
        mood.name,
      ]),
    )
    const table: Array<readonly [Phrase, string]> = [...moods].map(
      ([key, name]) => [key.split(' '), name],
    )
    for (const [mood, phrases] of Object.entries(synonyms)) {
      const name = moods.get(phraseOf(mood).join(' '))
      if (name === undefined)
        return yield* engineError(
          'invalid_config',
          `request_reading.toml [moods]: '${mood}' não é um Clima de moods.toml`,
        )
      for (const phrase of phrases) table.push([phraseOf(phrase), name])
    }
    return table
  })

/** One of `starts` at `i` and then a Clima in its clause, with only words
 * that join the others between them: the Clima and where its words end. */
const moodAfter = <V = string>(
  words: Words,
  i: number,
  table: ReadonlyArray<readonly [Phrase, V]>,
  context: ReadingContext,
  starts: ReadonlyArray<Phrase>,
): { readonly mood: V; readonly end: number } | undefined => {
  const negation = words.longest(i, starts)
  if (negation === 0) return undefined
  let at = i + negation
  while (
    words.clause(at) === words.clause(i) &&
    context.fillers.has(words.key(at)) &&
    longestOf(words, at, table) === undefined
  )
    at += 1
  if (words.clause(at) !== words.clause(i)) return undefined
  const best = longestOf(words, at, table)
  if (best === undefined || !words.span(i, at + best.length)) return undefined
  return { mood: best.value, end: at + best.length }
}

/** A negation at `i` and then a Clima in its clause ("nada de terror"). */
const negatedMood = (
  words: Words,
  i: number,
  table: ReadonlyArray<readonly [Phrase, string]>,
  context: ReadingContext,
) => moodAfter(words, i, table, context, context.negations)

/** Each Clima of popularity and the one of the other popularity. */
const popularityOpposites: Effect.Effect<
  ReadonlyMap<string, string>,
  EngineError,
  Environment
> = Effect.map(
  readMoods,
  (moods) =>
    new Map(
      moods.flatMap((mood) => {
        const other = moods.find(
          (m) => m.popularity !== null && m.popularity !== mood.popularity,
        )
        return mood.popularity !== null && other
          ? [[mood.name, other.name] as const]
          : []
      }),
    ),
)

const moodsReader = makeReader({
  field: 'moods',
  section: 'moods',
  vocabulary: MoodSynonyms,
  read: (words, synonyms, context) =>
    Effect.gen(function* () {
      const table = yield* moodTable(synonyms)
      const opposites = yield* popularityOpposites
      return scan(words, (i) => {
        const negated = negatedMood(words, i, table, context)
        const opposite = negated && opposites.get(negated.mood)
        if (negated && opposite !== undefined)
          return {
            start: i,
            end: negated.end,
            found: {
              request: { moods: [opposite] },
              label: `Clima: ${opposite}`,
            },
          }
        if (denied(words, i, context.negations)) return undefined
        const best = longestOf(words, i, table)
        return (
          best && {
            start: i,
            end: i + best.length,
            found: {
              request: { moods: [best.value] },
              label: `Clima: ${best.value}`,
            },
          }
        )
      })
    }),
})

// Só de um Clima: "só", "somente" or "apenas" and then a Clima in its clause ("só terror", "só filme de comédia"),
// with only words that join the others between them, is the Restrição only_mood of that Clima (#444). So is a genre
// noun of a Clima as the head of its clause ("filme de romance", "um suspense", "romance leve"; #532): from the
// start of the clause to the noun there are only the words of `[genre_nouns] before` and other Climas, and no hedge
// ("tipo", "meio") in the clause or starting the next one. The Clima read either way pulls the order too, as one
// asked for alone. The item takes the word, the words between and the Clima. A Clima of popularity has nothing to
// keep by, so "só conhecido" stays a Clima.

const GenreNouns = Schema.Struct({
  before: Schema.Array(Schema.String),
  hedges: Schema.Array(Schema.String),
  moods: MoodSynonyms,
})

type Table = ReadonlyArray<readonly [Phrase, string]>

interface Heads {
  readonly nouns: Table
  readonly moods: Table
  readonly before: ReadonlySet<string>
  readonly hedges: ReadonlyArray<Phrase>
}

/** The first word of the clause of the word at `i`. */
const clauseStart = (words: Words, i: number): number => {
  let at = i
  while (at > 0 && words.clause(at - 1) === words.clause(i)) at -= 1
  return at
}

const hedgeAt = (words: Words, at: number, hedges: ReadonlyArray<Phrase>) =>
  hedges.some((phrase) => phrase.every((key, n) => words.key(at + n) === key))

/** Whether one of `hedges` is anywhere in the clause of the word at `i`,
 * or starts the clause after it ("um terror, pode ser"). */
const hedged = (words: Words, i: number, hedges: ReadonlyArray<Phrase>) => {
  let at = clauseStart(words, i)
  for (; words.clause(at) === words.clause(i); at += 1)
    if (hedgeAt(words, at, hedges)) return true
  return words.clause(at) === words.clause(i) + 1 && hedgeAt(words, at, hedges)
}

/** Where the words before the noun at `i` start, when from the start of
 * its clause there are only words of `before` and Climas; the Climas are
 * left out. */
const headStart = (words: Words, i: number, heads: Heads) => {
  let start = clauseStart(words, i)
  let at = start
  while (at < i) {
    if (heads.before.has(words.key(at))) at += 1
    else {
      const mood = longestOf(words, at, heads.moods)
      if (mood === undefined) return undefined
      at += mood.length
      start = at
    }
  }
  return at === i ? start : undefined
}

const onlyClaim = (start: number, end: number, mood: string): Claim => ({
  start,
  end,
  found: {
    request: { onlyMoods: [mood], moods: [mood] },
    label: onlyMoodLabel([mood]),
  },
})

/** The genre noun at `i` as the head of its clause. */
const headNoun = (words: Words, i: number, heads: Heads) => {
  const noun = longestOf(words, i, heads.nouns)
  if (noun === undefined || hedged(words, i, heads.hedges)) return undefined
  const start = headStart(words, i, heads)
  return start === undefined || !words.span(start, i + noun.length)
    ? undefined
    : onlyClaim(start, i + noun.length, noun.value)
}

const headsOf = (file: Readonly<Record<string, unknown>>, moods: Table) =>
  Effect.gen(function* () {
    const genre = yield* decodeVocabulary(
      GenreNouns,
      'genre_nouns',
      file['genre_nouns'],
    )
    const keys = new Set(
      phrasesOf(Object.values(genre.moods).flat()).map((p) => p.join(' ')),
    )
    const nouns = (yield* moodTable(genre.moods)).filter(([phrase]) =>
      keys.has(phrase.join(' ')),
    )
    return {
      nouns,
      moods,
      before: new Set(phrasesOf(genre.before).map((p) => p.join(' '))),
      hedges: phrasesOf(genre.hedges),
    }
  })

const onlyMoodsReader: Reader = {
  field: 'onlyMoods',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const only = yield* onlyPhrases(file['only'])
      const synonyms = yield* decodeVocabulary(
        MoodSynonyms,
        'moods',
        file['moods'],
      )
      const table = yield* moodTable(synonyms)
      const heads = yield* headsOf(file, table)
      const opposites = yield* popularityOpposites
      return scan(words, (i) => {
        const found = moodAfter(words, i, table, context, only)
        if (found === undefined) return headNoun(words, i, heads)
        if (opposites.has(found.mood)) return undefined
        return onlyClaim(i, found.end, found.mood)
      })
    }),
}

// Nada de um Clima: a negation and then a Clima in its clause ("nada de terror", "sem comédia", "não quero nada
// tenso"), with only words that join the others between them, is the Restrição no_mood of that Clima (#272). The
// item takes the negation, the words between and the Clima. "nada triste" and "nada de chorar" stay the Restrição
// no_sad: those phrases are as long, and that reader comes first. A Clima of popularity turned away is its
// opposite, which `moods.ts` reads (#387).

const noMoodsReader = makeReader({
  field: 'noMoods',
  section: 'moods',
  vocabulary: MoodSynonyms,
  read: (words, synonyms, context) =>
    Effect.gen(function* () {
      const table = yield* moodTable(synonyms)
      const opposites = yield* popularityOpposites
      return scan(words, (i) => {
        const negated = negatedMood(words, i, table, context)
        if (negated === undefined || opposites.has(negated.mood))
          return undefined
        return {
          start: i,
          end: negated.end,
          found: {
            request: { noMoods: [negated.mood] },
            label: noMoodLabel([negated.mood]),
          },
        }
      })
    }),
})

// The Regra "de": "pelo gosto da Iara" orders by her taste, and she is a Presente too, as the Regra asks.

const byReader = makeReader({
  field: 'by',
  section: 'by',
  vocabulary: Phrases,
  read: (words, { phrases }, context) => {
    const table = phrasesOf(phrases)
    return Effect.succeed(
      scan(words, (i) => {
        const length = words.longest(i, table)
        const name = length > 0 ? nameAt(words, i + length, context) : undefined
        return (
          name && {
            start: i,
            end: name.end,
            found: personFound(name.people, ({ slug, name: label }) => ({
              request: { rule: 'by', by: slug, attendees: [slug] },
              label: `pelo gosto de ${label}`,
            })),
          }
        )
      }),
    )
  },
})

// The kind of title: "série", "seriado", "uma série pra começar" ask for Séries de TV (#512). Films are the
// default, so no words ask for them. "Um anime" is the Restrição anime over Séries, and "um filme de anime" the
// same over films (#3190); after a negation in its clause, the word asks for none.

const kindReader = makeReader({
  field: 'kind',
  section: 'kind',
  vocabulary: Schema.Struct({
    phrases: Schema.Array(Schema.String),
    anime: Schema.Struct({
      show: Schema.Array(Schema.String),
      film: Schema.Array(Schema.String),
    }),
  }),
  read: (words, { phrases, anime }, { negations }) => {
    const table = [
      [phrases, { kind: 'show' }, 'Série de TV'],
      [anime.show, { kind: 'show', anime: true }, 'Anime, série'],
      [anime.film, { kind: 'film', anime: true }, 'Anime, filme'],
    ] as const
    const kinds = table.flatMap(([texts, request, label]) =>
      phrasesOf(texts).map((phrase) => [phrase, { request, label }] as const),
    )
    return Effect.succeed(
      scan(words, (i) => {
        const found = longestOf(words, i, kinds)
        if (found === undefined) return undefined
        return 'anime' in found.value.request && denied(words, i, negations)
          ? undefined
          : { start: i, end: i + found.length, found: found.value }
      }),
    )
  },
})

// Painel [panel] in words (#501): "mais desconhecido", "um clássico", "bem pesado", "me surpreenda" put a slider on
// a step. `[panel.<slider>]` of the vocabulary gives each step its phrases, for the sliders of `panelSliders()`
// only; the label is the slider's and the step's, from `panel.toml`. A phrase after a negation in its clause ("nada
// clássico") is not read: which end the Dono means is not said. The Climas' own words stay theirs: "desconhecido"
// alone is the Clima desconhecido, the alias of step 4 (#481), and "leve" the Clima leve, a chip the slider is not
// (#484).

/** `[panel]`: per slider, per step (1 to 5), its phrases. */
const PanelWords = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Schema.Array(Schema.String)),
)

const refuse = (why: string) =>
  engineError('invalid_config', `request_reading.toml [panel]: ${why}`)

const panelReader = makeReader({
  field: 'panel',
  section: 'panel',
  vocabulary: PanelWords,
  read: (words, vocabulary, context) =>
    Effect.gen(function* () {
      const sliders = yield* panelSliders
      const table: Array<
        readonly [Phrase, { request: ReadFields; label: string }]
      > = []
      for (const [name, steps] of Object.entries(vocabulary)) {
        const slider = sliders.find((s) => s.name === name)
        if (slider === undefined)
          return yield* refuse(`a régua '${name}' não está no Painel`)
        for (const [key, phrases] of Object.entries(steps)) {
          const step = slider.steps.find((s) => String(s.step) === key)
          if (step === undefined)
            return yield* refuse(
              `a régua '${name}' vai de 1 a ${slider.steps.length}, não ${key}`,
            )
          const found = {
            request: {
              panel: { [name]: step.step as PanelStepNumber },
            } as ReadFields,
            label: `${slider.label}: ${step.label}`,
          }
          for (const phrase of phrases) table.push([phraseOf(phrase), found])
        }
      }
      return scan(words, (i) => {
        if (denied(words, i, context.negations)) return undefined
        const best = longestOf(words, i, table)
        return best && { start: i, end: i + best.length, found: best.value }
      })
    }),
})

// Programa: a name of `presets.toml` ("Encontro", "noite com as crianças") is its Climas and Restrições, the same
// as its chip on Nova Sessão (#402); so is a name of the Dono's own Programas (#634), which only she sees. A longer
// name wins over the words in it: "noite com as crianças" is the Programa, not only the child.

/** How a Programa reads on the page. */
const presetLabel = (name: string) => `Programa: ${name}`

const presetReader: Reader = {
  field: 'preset',
  open: false,
  read: (words, _file, context) =>
    Effect.gen(function* () {
      const listed = yield* presets({ viewer: context.owner?.slug ?? null })
      const table = listed.map(
        (preset) =>
          [phraseOf(preset.name), preset] as readonly [Phrase, typeof preset],
      )
      return scan(words, (i) => {
        const best = longestOf(words, i, table)
        return (
          best && {
            start: i,
            end: i + best.length,
            found: {
              request: best.value.fields,
              label: presetLabel(best.value.name),
            },
          }
        )
      })
    }),
}

// How many films: "5 filmes", "três opções", "só 3". "Um filme", with the number in words, is an article, not a
// count.

const DIGITS = /^\d+$/u

const countClaim = (start: number, end: number, count: number): Claim => ({
  start,
  end,
  found: {
    request: { count },
    label: count === 1 ? '1 filme' : `${count} filmes`,
  },
})

const countReader = makeReader({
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

// The lowest IMDb rating (#648): "nota 8 ou mais", "nota acima de 7,5", "bem avaliado". The number needs "nota"
// before it, so "8 filmes" stays a count; one off the Restrição's steps (7 to 9,5, by 0,5) is not read. "muito
// conhecido" is the Clima of popularity, not this.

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

const minRatingReader = makeReader({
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

// How long a film may last: "até 2h", "no máximo 90 minutos", "uma hora e meia", "curto" set the maximum; "umas
// 2h30" is about that, the time and a quarter of an hour more (#540); "pelo menos 2h", "nada curto", "filme longo"
// set the minimum, the Duração mínima (#540); "entre 1h30 e 2h" sets both. "nada muito longo" is the long film
// denied, a maximum (#1072). A time said ("até 1h45") takes the words of a vague phrase for the same end ("mais
// curto") without an item of its own (#1072). "2h", "1h30" and "90min" are one word each.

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

const durationReader = makeReader({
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

// The release years: "dos anos 90", "depois de 2010", "a partir de 2010", "antes de 1980", "até 2015", "entre 1990
// e 2000". "Depois" and "antes" leave the year out: "depois de 2010" is from 2011.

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

const yearReader = makeReader({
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

// Gênero e tag no pedido (#1073): an IMDb genre or a tag of the vocabulary
// outside the Climas, read as the Filtros de lista (#988) send them.
// - After a negation in its clause, with only words that join the others
//   between them ("nada de animação", "sem documentário"), it is excluded:
//   an IMDb genre of `[imdb_genres]` goes in `filters.exclude.genres`, any
//   other tag of the vocabulary in `filters.exclude.tags`.
// - As the head of its clause, by the rule of `[genre_nouns]` ("um noir
//   dos anos 40", "uma animação", "filme de faroeste"; #532), it is the
//   core of the request: an IMDb genre goes in `filters.include.genres`,
//   another tag is "só de uma tag" (`onlyTags`, which pulls too, #587).
// The item takes only the genre's words (and the negation's), so another
// reader's item of as many words wins: this reader is the last, and a
// Clima, Nada lento or the Painel keep the words they read before
// (#532, #272).

/** Each IMDb genre (as `generos_imdb` names it) and its phrases. */
const ImdbGenres = Schema.Record(Schema.String, Schema.Array(Schema.String))

type Value =
  | { readonly genre: string; readonly tag?: undefined }
  | { readonly tag: string; readonly genre?: undefined }

type FiltersTable = ReadonlyArray<readonly [Phrase, Value]>

/** The genres first: a phrase that names a genre and a tag ("noir") is
 * the genre, as the first entry wins a tie. A tag whose words only join
 * the others is left out. */
const tableOf = (
  genres: typeof ImdbGenres.Type,
  tags: ReadonlyArray<readonly [ReadonlyArray<string>, string]>,
  fillers: ReadonlySet<string>,
): FiltersTable => [
  ...Object.entries(genres).flatMap(([genre, phrases]) =>
    phrases.map((phrase) => [phraseOf(phrase), { genre }] as const),
  ),
  ...tags
    .filter(([phrase]) => phrase.some((key) => !fillers.has(key)))
    .map(([phrase, tag]) => [phrase, { tag }] as const),
]

const excluded = (value: Value): ReadFields => ({
  filters: {
    exclude:
      value.genre !== undefined
        ? { genres: [value.genre] }
        : { tags: [value.tag] },
  },
})

const core = (value: Value): ReadFields =>
  value.genre !== undefined
    ? { filters: { include: { genres: [value.genre] } } }
    : { onlyTags: [value.tag], tags: [value.tag] }

const filtersLabelOf = (request: ReadFields): string =>
  request.filters
    ? listFiltersLabel(request.filters)
    : onlyTagLabel(request.onlyTags ?? [])

const claim = (start: number, end: number, request: ReadFields): Claim => ({
  start,
  end,
  found: { request, label: filtersLabelOf(request) },
})

/** The genre or tag at `i` as the head of its clause. */
const headAt = (words: Words, i: number, table: FiltersTable, heads: Heads) => {
  const found = longestOf(words, i, table)
  if (found === undefined || hedged(words, i, heads.hedges)) return undefined
  const start = headStart(words, i, heads)
  return start === undefined || !words.span(i, i + found.length)
    ? undefined
    : claim(i, i + found.length, core(found.value))
}

const filtersReader: Reader = {
  field: 'filters',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const genres = yield* Schema.decodeUnknownEffect(ImdbGenres)(
        file['imdb_genres'],
      ).pipe(
        Effect.mapError((error) =>
          engineError(
            'invalid_config',
            `request_reading.toml [imdb_genres]: ${error.message}`,
          ),
        ),
      )
      const synonyms = yield* Schema.decodeUnknownEffect(MoodSynonyms)(
        file['moods'],
      ).pipe(
        Effect.mapError((error) =>
          engineError(
            'invalid_config',
            `request_reading.toml [moods]: ${error.message}`,
          ),
        ),
      )
      const heads = yield* headsOf(file, yield* moodTable(synonyms))
      const tags = yield* (yield* Sqlite).read(tagPhrases)
      const table = tableOf(genres, tags, context.fillers)
      return scan(words, (i) => {
        const negated = moodAfter(words, i, table, context, context.negations)
        return negated === undefined
          ? headAt(words, i, table, heads)
          : claim(i, negated.end, excluded(negated.mood))
      })
    }),
}

// The original language: "filme nacional", "em português", "francês", as the code the Restrição takes.

const languageReader = makeReader({
  field: 'language',
  section: 'language',
  vocabulary: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  read: (words, codes) => {
    const table = Object.entries(codes).flatMap(([code, phrases]) =>
      phrases.map((phrase) => [phraseOf(phrase), code] as const),
    )
    return Effect.succeed(
      scan(words, (i) => {
        const best = longestOf(words, i, table)
        return (
          best && {
            start: i,
            end: i + best.length,
            found: {
              request: { language: best.value },
              label: languageModule.label({
                name: 'language',
                language: best.value,
              }),
            },
          }
        )
      }),
    )
  },
})

// Parecido: "parecido com Amélie", "tipo Amélie", "entre Amélie e Her". A title ends with its clause, at the next
// word another item took, or at the next "parecido com"; the Catálogo search, on films only, resolves it. Only one
// clear film is taken: the one with a title (any of them, #469) that is it whole, or the search's only one.
// Anything else is ambiguous, with the films found.

interface Search {
  readonly start: number
  readonly films: ReadonlyArray<FilmMatch>
  readonly clear: FilmMatch | undefined
}

interface Split {
  readonly left: Search
  readonly right: Search
  /** Where the "e" is, and where the second title starts. */
  readonly and: number
  readonly rightStart: number
}

const search = (words: Words, start: number, end: number) =>
  Effect.gen(function* () {
    const query = words.text(start, end)
    const found =
      searchKey(query).length < SEARCH_MIN_LENGTH
        ? []
        : (yield* searchCatalog({ query, kinds: ['film'] })).films
    // A title of another country (#3816) makes no name ambiguous.
    const own = found.filter((f) => !f.otherCountry)
    const films = own.length > 0 ? own : found
    const whole = films.filter((f) => f.exact)
    const [only] = whole.length > 0 ? whole : films
    const clear = whole.length === 1 || films.length === 1 ? only : undefined
    return { start, films, clear } satisfies Search
  })

/** The title from `start` to before `end`, and without the words that
 * only join the others at its start ("ao Poeira") when that makes it
 * clear. Else the first search with any film says what is ambiguous. */
const title = (
  words: Words,
  start: number,
  end: number,
  fillers: ReadonlySet<string>,
): Effect.Effect<
  Search,
  EngineError | SqliteError,
  Sqlite | PlaceholderServices
> =>
  Effect.gen(function* () {
    const here = yield* search(words, start, end)
    if (here.clear || start + 1 >= end || !fillers.has(words.key(start)))
      return here
    const rest = yield* title(words, start + 1, end, fillers)
    return rest.clear || here.films.length === 0 ? rest : here
  })

const found = ({ films, clear }: Search): Found =>
  clear
    ? {
        request: { similar: [clear.id] },
        label: similarModule.label({
          name: 'similar',
          films: [clear.id],
          titles: [clear.title],
        }),
      }
    : {
        candidates: films.map((f) => ({
          id: f.id,
          label: f.year === null ? f.title : `${f.title} (${f.year})`,
        })),
      }

/** Where the title from `start` ends, without the words that only join
 * the others at its end. */
const titleEnd = (
  words: Words,
  triggers: ReadonlyArray<Phrase>,
  fillers: ReadonlySet<string>,
  start: number,
) => {
  let end = start
  while (
    words.span(start, end + 1) &&
    (end === start || words.longest(end, triggers) === 0)
  )
    end += 1
  while (end > start && fillers.has(words.key(end - 1))) end -= 1
  return end
}

/** "entre X e Y" from `i`, the titles from `start` to before `end`: the
 * first "e" where both titles are clear, or else the first "e". */
const betweenClaims = (
  words: Words,
  and: ReadonlyArray<Phrase>,
  fillers: ReadonlySet<string>,
  span: { readonly i: number; readonly start: number; readonly end: number },
): Effect.Effect<
  ReadonlyArray<Claim>,
  EngineError | SqliteError,
  Sqlite | PlaceholderServices
> =>
  Effect.gen(function* () {
    const { i, start, end } = span
    const splits: Split[] = []
    for (let at = start + 1; at < end - 1; at += 1) {
      const gap = words.longest(at, and)
      if (gap === 0) continue
      splits.push({
        left: yield* title(words, start, at, fillers),
        right: yield* title(words, at + gap, end, fillers),
        and: at,
        rightStart: at + gap,
      })
      if (splits.at(-1)?.left.clear && splits.at(-1)?.right.clear) break
    }
    const chosen =
      splits.find((s) => s.left.clear && s.right.clear) ?? splits[0]
    if (!chosen) return []
    const { left, right, rightStart } = chosen
    return [
      {
        start: i,
        end: rightStart,
        quote: { start: left.start, end: chosen.and },
        found: found(left),
      },
      {
        start: rightStart,
        end,
        quote: { start: right.start, end },
        found: found(right),
      },
    ]
  })

const similarReader = makeReader({
  field: 'similar',
  section: 'similar',
  open: true,
  vocabulary: Schema.Struct({
    phrases: Schema.Array(Schema.String),
    between: Schema.Array(Schema.String),
    and: Schema.Array(Schema.String),
  }),
  read: (words, vocabulary, context): ReadEffect =>
    Effect.gen(function* () {
      const like = phrasesOf(vocabulary.phrases)
      const between = phrasesOf(vocabulary.between)
      const and = phrasesOf(vocabulary.and)
      const triggers: Phrase[] = [...like, ...between]

      const claims: Claim[] = []
      for (let i = 0; i < words.length; i += 1) {
        // The words of "entre" (two titles) or of "parecido com" (one).
        const betweenLength = words.longest(i, between)
        const likeLength = betweenLength > 0 ? 0 : words.longest(i, like)
        const start = i + betweenLength + likeLength
        const end =
          start > i ? titleEnd(words, triggers, context.fillers, start) : start
        if (end === start) continue
        if (likeLength > 0) {
          const read = yield* title(words, start, end, context.fillers)
          claims.push({
            start: i,
            end,
            quote: { start: read.start, end },
            found: found(read),
          })
          continue
        }
        claims.push(
          ...(yield* betweenClaims(words, and, context.fillers, {
            i,
            start,
            end,
          })),
        )
      }
      return claims
    }),
})

// Com fulano (#649): "um do Kubrick", "com a Fernanda Torres", "dirigido por Agnès Varda". After a word of
// `before`, the longest name the Catálogo search finds as one person: the one whose whole name it is (#447), or the
// search's only one. A name of more than one person is not read, and comes back not understood; so is a Pessoa's
// name, which stays a Presente or the Regra's "de".

const Vocabulary = Schema.Struct({
  before: Schema.Array(Schema.String),
  max_words: Schema.Int.check(Schema.isGreaterThan(0)),
})

/** The longest clear name from `start`, up to `most` words. A longer
 * name finds no more than a shorter one, so the search stops at the
 * first that finds none. */
const longestPerson = (words: Words, start: number, most: number) =>
  Effect.gen(function* () {
    let found:
      | { readonly end: number; readonly person: NamedPerson }
      | undefined
    for (let end = start + 1; end <= start + most; end += 1) {
      if (!words.span(start, end)) break
      const person = yield* personNamed(words.text(start, end))
      if (person === null) break
      if (person) found = { end, person }
    }
    return found
  })

const withPersonReader = makeReader({
  field: 'withPeople',
  section: 'with_person',
  vocabulary: Vocabulary,
  read: (words, vocabulary, context): ReadEffect =>
    Effect.gen(function* () {
      const before = phrasesOf(vocabulary.before)
      const claims: Claim[] = []
      for (let i = 0; i < words.length; i += 1) {
        const lead = words.longest(i, before)
        const start = i + lead
        if (lead === 0 || nameAt(words, start, context)) continue
        const found = yield* longestPerson(words, start, vocabulary.max_words)
        if (found)
          claims.push({
            start: i,
            end: found.end,
            found: {
              request: { withPeople: [found.person.id] },
              label: withPersonLabel([found.person.label]),
            },
          })
      }
      return claims
    }),
})

// Tag pedida (#587): "tipo enemies to lovers", "com a tag heist" pull the tag (`tags`); "só heist" keeps only its
// films (`onlyTags`) and pulls too, as "só terror" does for a Clima. The tag is any name or pt-BR label of the tag
// vocabulary (`searchTags`), after one of the words of `[tags]` (or of `[only]`) in its clause, with only words
// that join the others between them. A Clima wins the same words: "só terror" stays `onlyMoods`, because the
// Climas' readers come first.

const Words = Schema.Struct({ words: Schema.Array(Schema.String) })

const decode = (section: string, value: unknown) =>
  Schema.decodeUnknownEffect(Words)(value).pipe(
    Effect.mapError((error) =>
      engineError(
        'invalid_config',
        `request_reading.toml [${section}]: ${error.message}`,
      ),
    ),
  )

const tagsReader: Reader = {
  field: 'tags',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const pull = phrasesOf((yield* decode('tags', file['tags'])).words)
      const only = phrasesOf((yield* decode('only', file['only'])).words)
      const table = yield* (yield* Sqlite).read(tagPhrases)
      return scan(words, (i) => {
        const pulled = moodAfter(words, i, table, context, pull)
        if (pulled !== undefined)
          return {
            start: i,
            end: pulled.end,
            found: {
              request: { tags: [pulled.mood] },
              label: tagLabel([pulled.mood]),
            },
          }
        const kept = moodAfter(words, i, table, context, only)
        if (kept === undefined) return undefined
        return {
          start: i,
          end: kept.end,
          found: {
            request: { onlyTags: [kept.mood], tags: [kept.mood] },
            label: onlyTagLabel([kept.mood]),
          },
        }
      })
    }),
}

// Só o que temos (#496): "só", "somente" or "apenas" and then, in its clause, what the group has ("só o que temos")
// or a service ("só na Netflix"), with only words that join the others between them. What the group has reads with
// no services, for the app to put the Casa's in; a service reads as its TMDB provider id, and its name as written
// in `[only_ours.services]`.

const PreferencesVocabulary = Schema.Struct({
  ours: Schema.Array(Schema.String),
  services: Schema.Record(Schema.String, Schema.Int),
})

/** What the group has, or a service by its name. */
const OURS = ''

const onlyOursReader: Reader = {
  field: 'onlyOurs',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const only = yield* onlyPhrases(file['only'])
      const vocabulary = yield* decodeVocabulary(
        PreferencesVocabulary,
        'only_ours',
        file['only_ours'],
      )
      const table: Array<readonly [Phrase, string]> = [
        ...vocabulary.ours.map((phrase) => [phraseOf(phrase), OURS] as const),
        ...Object.keys(vocabulary.services).map(
          (name) => [phraseOf(name), name] as const,
        ),
      ]
      return scan(words, (i) => {
        const found = moodAfter(words, i, table, context, only)
        if (found === undefined) return undefined
        const name = found.mood
        return {
          start: i,
          end: found.end,
          found:
            name === OURS
              ? { request: { onlyOurs: {} }, label: ONLY_OURS_LABEL }
              : {
                  request: {
                    onlyOurs: { services: [vocabulary.services[name] ?? 0] },
                  },
                  label: `só ${name}`,
                },
        }
      })
    }),
}

// The Restrição unseen: "que ninguém viu".

const unseenReader = flagReader(
  'unseen',
  'unseen',
  { unseen: true },
  unseenModule.label({ name: 'unseen' }),
)

// The Restrição watchlist_only: "das nossas listas", "da watchlist" (#504).

const watchlistOnlyReader = flagReader(
  'watchlistOnly',
  'watchlist_only',
  { watchlistOnly: true },
  watchlistOnlyModule.label({ name: 'watchlist_only' }),
)

// The Restrição no_sad: "nada triste".

const noSadReader = flagReader(
  'noSad',
  'no_sad',
  { noSad: true },
  noSadModule.label({ name: 'no_sad' }),
)

// The Restrição no_slow: "nada lento".

const noSlowReader = flagReader(
  'noSlow',
  'no_slow',
  { noSlow: true },
  noSlowModule.label({ name: 'no_slow' }),
)

// The Restrição no_violence: "nada violento", "sem tiroteio" (#539).

const noViolenceReader = flagReader(
  'noViolence',
  'no_violence',
  { noViolence: true },
  noViolenceModule.label({ name: 'no_violence' }),
)

// The readers of the Leitura do pedido, one per kind of field. A new kind joins its domain module and the list
// below. Its phrases go in `config/request_reading.toml`. The order only breaks a tie between two readers that
// claim the same words.

export const READERS: ReadonlyArray<Reader> = [
  attendeesReader,
  byReader,
  kindReader,
  // Before the Climas: a genre noun alone is claimed by both, and the only
  // Clima wins the tie (#532).
  onlyMoodsReader,
  moodsReader,
  durationReader,
  childReader,
  yearReader,
  languageReader,
  unseenReader,
  noSlowReader,
  noViolenceReader,
  noSadReader,
  noMoodsReader,
  tagsReader,
  minRatingReader,
  withPersonReader,
  onlyOursReader,
  watchlistOnlyReader,
  countReader,
  similarReader,
  presetReader,
  panelReader,
  householdReader,
  // Last: a genre or tag it reads as the core of the request loses the
  // same words to a Clima, the Painel or a Restrição (#1073).
  filtersReader,
]
