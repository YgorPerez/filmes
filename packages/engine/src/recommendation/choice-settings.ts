import type { Level, Link } from '../evidence/ruler.ts'
import { pyFloat, pyInt } from '../compat/text.ts'
import type { YamlMapping, YamlValue } from '../data/yaml.ts'
import type { Weights } from '../runtime/EngineError.ts'
import type { TitleKind } from './candidates.ts'

// Como o app escolhe [choice settings] (#1000, map #985): the numbers of `config/weights.toml` a Pessoa may set for
// herself. The minimum IMDb rating and votes of a Candidate, for films and for Séries de TV; the weight of each elo
// of the content path; and the bonuses the Regra adds for the film itself (the IMDb rating, prizes, critics, and what the
// Época do grupo takes away).
//
// Her file keeps only the values off the default (`settings:` in her frontmatter), so a value she never touched
// follows the config. In a group the minimums take the strictest Presente and the bonuses the mean; a Presente who
// set nothing counts with the defaults. The elo weights are not merged: each Presente's apply only to her own
// Evidências (#1300), as the old Ajuste did. The ranking runs on the config with the merged values in place, and
// the Session's version records what it used off the default.
//
// The old Ajuste (`adjustments:`, map #454) is folded into the elo weights (#1300): `none` is Não conta (0), `low`
// half the weight, `high` 1.5 times it, over what she set for the elo. Her file keeps it until it is next saved,
// when `settings.links` takes its place.

/** The bonuses, by their key in `settings.bonuses`. */
export const BONUSES = ['imdb_rating', 'awards', 'critics', 'era'] as const
export type Bonus = (typeof BONUSES)[number]

/** The elos, in the order the screen shows them. */
export const SETTING_LINKS = [
  'cast',
  'series',
] as const satisfies readonly Link[]

/** The weights that left with their signals (#3823). A file or an app from before may still have one: it is ignored,
 * and the next save drops it. */
const RETIRED: ReadonlySet<string> = new Set([
  'links.director',
  'links.writer',
  'links.genre',
  'links.cinematography',
  'links.producer',
  'links.creator',
  'bonuses.curated_lists',
])

/** A minimum, by kind of title. */
export interface Minimums {
  readonly min_rating: number
  readonly min_votes: number
}

/** Every value, as the ranking uses it. */
export interface ChoiceValues {
  readonly film: Minimums
  readonly show: Minimums
  readonly links: Readonly<Record<string, number>>
  readonly bonuses: Readonly<Record<Bonus, number>>
}

/** What her file keeps: only the values off the default. */
export interface ChoiceSettings {
  readonly film?: Partial<Minimums>
  readonly show?: Partial<Minimums>
  readonly links?: Readonly<Record<string, number>>
  readonly bonuses?: Partial<Record<Bonus, number>>
}

/** What a list used off the default (#1300), as its Session's version
 * records it: the merged minimums and bonuses, and each Presente's elo
 * weights by her slug. */
export interface UsedSettings {
  readonly film?: Partial<Minimums>
  readonly show?: Partial<Minimums>
  readonly links?: Readonly<Record<string, Readonly<Record<string, number>>>>
  readonly bonuses?: Partial<Record<Bonus, number>>
}

/** The bounds a value must fall in. */
export const BOUNDS = {
  min_rating: { min: 1, max: 9.5 },
  // The Catálogo loads the titles with 100 votes or more.
  min_votes: { min: 100, max: 10_000_000 },
  weight: { min: 0, max: 5 },
} as const

/** The values of the config: today's numbers. Both kinds of title share
 * the `[catalog]` minimums (#512). The elos are the ones of
 * `[path.weight]`, in the screen's order. */
export const defaultValues = (weights: Weights): ChoiceValues => {
  const minimums = {
    min_rating: weights.catalog.min_imdb_rating,
    min_votes: weights.catalog.min_votes,
  }
  return {
    film: minimums,
    show: minimums,
    links: Object.fromEntries(
      SETTING_LINKS.filter((link) => link in weights.path.weight).map(
        (link) => [link, weights.path.weight[link] ?? 0],
      ),
    ),
    bonuses: {
      imdb_rating: weights.imdb_rating.weight,
      awards: weights.awards.weight,
      critics: weights.critics.weight,
      era: weights.era.weight,
    },
  }
}

/** Four places: a mean of three never ends in a long tail of digits, and
 * two values that print the same are the same. */
const round = (value: number) => Math.round(value * 10_000) / 10_000

/** Her values: her settings over the defaults. A link the config does not
 * have is left out. */
export const valuesOf = (
  defaults: ChoiceValues,
  settings: ChoiceSettings | undefined,
): ChoiceValues => ({
  film: { ...defaults.film, ...settings?.film },
  show: { ...defaults.show, ...settings?.show },
  links: Object.fromEntries(
    Object.entries(defaults.links).map(([link, value]) => [
      link,
      settings?.links?.[link] ?? value,
    ]),
  ),
  bonuses: { ...defaults.bonuses, ...settings?.bonuses },
})

const mean = (values: ReadonlyArray<number>) =>
  round(values.reduce((sum, value) => sum + value, 0) / values.length)

/** The values of a group: the strictest minimums (the highest) and the
 * mean of the bonuses; one Pessoa's are hers. The elo weights are each
 * Presente's own (#1300, `linksOffDefault`), so here they stay the
 * defaults. */
export const mergeValues = (
  defaults: ChoiceValues,
  each: ReadonlyArray<ChoiceValues>,
): ChoiceValues => {
  if (each.length === 0) return defaults
  const strictest = (kind: TitleKind): Minimums => ({
    min_rating: Math.max(...each.map((v) => v[kind].min_rating)),
    min_votes: Math.max(...each.map((v) => v[kind].min_votes)),
  })
  return {
    film: strictest('film'),
    show: strictest('show'),
    links: defaults.links,
    bonuses: Object.fromEntries(
      BONUSES.map((bonus) => [bonus, mean(each.map((v) => v.bonuses[bonus]))]),
    ) as Record<Bonus, number>,
  }
}

const offRecord = <K extends string>(
  values: Readonly<Record<K, number>>,
  defaults: Readonly<Record<K, number>>,
): Partial<Record<K, number>> | undefined => {
  const off = Object.entries(values).filter(
    ([key, value]) => round(value as number) !== round(defaults[key as K]),
  )
  return off.length === 0
    ? undefined
    : (Object.fromEntries(off) as Partial<Record<K, number>>)
}

/** The values off the default, as her file or a Session's version keeps
 * them; empty when every value is the default. */
export const offDefault = (
  values: ChoiceValues,
  defaults: ChoiceValues,
): ChoiceSettings => {
  const parts = {
    film: offRecord(values.film, defaults.film),
    show: offRecord(values.show, defaults.show),
    links: offRecord(values.links, defaults.links),
    bonuses: offRecord(values.bonuses, defaults.bonuses),
  }
  return Object.fromEntries(
    Object.entries(parts).filter(([, part]) => part !== undefined),
  ) as ChoiceSettings
}

/** Whether the settings say nothing (every value the default). */
export const isEmpty = (settings: ChoiceSettings | UsedSettings) =>
  Object.keys(settings).length === 0

/** The config with `values` in place, for a list of `kind`: the Candidate
 * minimums of that kind and the bonuses. The elos' weights go to the round
 * by Presente (`linksOffDefault`), not here. */
export const weightsWith = (
  weights: Weights,
  values: ChoiceValues,
  kind: TitleKind,
): Weights => ({
  ...weights,
  catalog: {
    ...weights.catalog,
    min_imdb_rating: values[kind].min_rating,
    min_votes: values[kind].min_votes,
  },
  imdb_rating: { ...weights.imdb_rating, weight: values.bonuses.imdb_rating },
  awards: { ...weights.awards, weight: values.bonuses.awards },
  critics: { ...weights.critics, weight: values.bonuses.critics },
  era: { ...weights.era, weight: values.bonuses.era },
})

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const KIND_LABEL = { film: 'filmes', show: 'séries' } as const

/** Settings read from JSON (the API) or from her file, checked: a part,
 * an elo or a bonus it does not know, a value out of its bounds, or votes
 * that are not whole are the message of what is wrong. */
export const checkSettings = (value: unknown): ChoiceSettings | string => {
  if (value === undefined || value === null) return {}
  if (!isRecord(value)) return 'as configurações precisam ser um objeto'
  const settings: Record<string, unknown> = {}
  for (const [part, inner] of Object.entries(value)) {
    if (!isRecord(inner)) return `${part} precisa ser um objeto`
    const out: Record<string, number> = {}
    for (const [key, item] of Object.entries(inner)) {
      if (RETIRED.has(`${part}.${key}`)) continue
      if (!isNumber(item)) return `${part}.${key} precisa ser um número`
      if (part === 'film' || part === 'show') {
        if (key !== 'min_rating' && key !== 'min_votes')
          return `${part}.${key}: use min_rating ou min_votes`
        const bounds = BOUNDS[key]
        if (item < bounds.min || item > bounds.max)
          return `${key === 'min_rating' ? 'nota mínima' : 'votos mínimos'} de ${KIND_LABEL[part]} fora de ${bounds.min} a ${bounds.max}: ${item}`
        if (key === 'min_votes' && !Number.isInteger(item))
          return `votos mínimos de ${KIND_LABEL[part]} precisam ser inteiros: ${item}`
      } else if (part === 'links' || part === 'bonuses') {
        const known: readonly string[] =
          part === 'links' ? SETTING_LINKS : BONUSES
        if (!known.includes(key))
          return `${part}.${key}: use ${known.join(', ')}`
        if (item < BOUNDS.weight.min || item > BOUNDS.weight.max)
          return `${part}.${key} fora de ${BOUNDS.weight.min} a ${BOUNDS.weight.max}: ${item}`
      } else return `${part}: use film, show, links ou bonuses`
      out[key] = item
    }
    if (Object.keys(out).length > 0) settings[part] = out
  }
  return settings as ChoiceSettings
}

/** Her file's `settings:`, in the order of the parts; the votes as ints,
 * the rest as floats. */
export const encodeSettings = (settings: ChoiceSettings): YamlMapping =>
  new Map(
    (['film', 'show', 'links', 'bonuses'] as const)
      .filter((part) => settings[part] !== undefined)
      .map((part): [string, YamlValue] => [
        part,
        new Map(
          Object.entries(settings[part] ?? {}).map(
            ([key, value]): [string, YamlValue] => [
              key,
              key === 'min_votes'
                ? pyInt(value as number)
                : pyFloat(value as number),
            ],
          ),
        ),
      ]),
  )

/** What the old Ajuste's level does to the elo's weight (#1300). */
const LEGACY_LEVEL_FACTOR: Readonly<Record<Exclude<Level, 'normal'>, number>> =
  { none: 0, low: 0.5, high: 1.5 }

/** An old Ajuste, as her file may still keep it. */
interface LegacyAdjustment {
  readonly link: Link
  readonly level: Exclude<Level, 'normal'>
}

/** Her settings with the old Ajustes folded into the elo weights (#1300):
 * the weight she set for the elo (or the default) times the level's
 * factor, within the bounds. Off the default only. */
export const foldAdjustments = (
  defaults: ChoiceValues,
  settings: ChoiceSettings | undefined,
  adjustments: ReadonlyArray<LegacyAdjustment>,
): ChoiceSettings => {
  const values = valuesOf(defaults, settings)
  const links = { ...values.links }
  for (const { link, level } of adjustments)
    if (link in links)
      links[link] = Math.min(
        BOUNDS.weight.max,
        round((links[link] ?? 0) * LEGACY_LEVEL_FACTOR[level]),
      )
  return offDefault({ ...values, links }, defaults)
}

/** The elo weights off the default of each Presente who has some, for the
 * round: each one's apply only to her own Evidências (#1300). */
export const linksOffDefault = (
  defaults: ChoiceValues,
  each: ReadonlyMap<string, ChoiceValues>,
): ReadonlyMap<string, Readonly<Record<string, number>>> =>
  new Map(
    [...each].flatMap(([slug, values]) => {
      const off = offRecord(values.links, defaults.links)
      return off === undefined ? [] : [[slug, off as Record<string, number>]]
    }),
  )
