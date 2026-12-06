// What the "Nova Sessão" form posts (`POST /sessoes/nova/enviar`, with
// `ler=sim` for "Ler") and what the pages hear back in their query:
// `/sessoes/<id>?feito=aberta`, `/sessoes/nova?nota=<the form "Ler" filled>`
// or `/sessoes/nova?erro=<refusal>`. Shared by the page and the server
// (`platform/sessions.ts`), so nothing here imports the engine.
//
// Fields (PT, as the other forms): `presentes` (repeated, slugs), `regra`
// (`padrao` | `media` | `de`) and `de` (a slug), `climas` (repeated),
// `quantos`, `pedido` (the Dono's words), and the Restrições: `duracao`
// (minutes), `desde`/`ate` (years), `idioma`, `crianca` (age, 0 = no age),
// `gatilhos` and `parecido` (lists separated by commas), `sem-ja-visto`,
// `sem-lento`, `sem-tristeza`, `so-das-listas` (checkboxes, #504), `sem-climas` (repeated, the
// Climas turned away, #272, #346; a value may be a comma list), `com` (the
// people of the Com fulano, Wikidata QIDs by comma, #650), `serie` (`anterior` |
// `todos` | `tanto-faz`, the Série na ordem, #165), and `casa` (the slug of
// the Casa the form was filled from, #489; its chip posts `usar-casa`), and
// Só o que temos (#500): `so-o-que-temos` (checkbox) with `servico`
// (repeated, TMDB provider ids); with no `servico`, the Casa's.

import { all, field, oneOf, within } from './form-fields'
import { PROGRAM_SAVE_REFUSALS } from './programs'

/** The Regras the form offers, by their value in the form. */
export const RULE_CHOICES = {
  padrao: 'default',
  media: 'average',
  de: 'by',
} as const
type RuleChoice = keyof typeof RULE_CHOICES
const ruleChoices = Object.keys(RULE_CHOICES) as RuleChoice[]

/** The Série na ordem's modes the form offers, by their value in the form
 * (the engine's `SERIES_ORDER_MODES`); `anterior` is the engine's default. */
export const SERIES_ORDER_CHOICES = {
  anterior: 'previous',
  todos: 'all',
  'tanto-faz': 'off',
} as const
export type SeriesOrderChoice = keyof typeof SERIES_ORDER_CHOICES
export const DEFAULT_SERIES_ORDER_CHOICE: SeriesOrderChoice = 'anterior'
const seriesOrderChoices = Object.keys(
  SERIES_ORDER_CHOICES,
) as SeriesOrderChoice[]

/** The oldest child the Restrição takes (the engine's `MAX_CHILD_AGE`). */
export const MAX_CHILD_AGE = 17

/** The Session the form asks for, with the engine's field names
 * (`RecommendSessionRequest`). */
export type SessionRequestForm = {
  attendees: string[]
  rule: (typeof RULE_CHOICES)[RuleChoice]
  by?: string
  moods: string[]
  count?: number
  request?: string
  maxDuration?: number
  since?: number
  until?: number
  language?: string
  child?: number
  triggers?: string[]
  similar?: string[]
  withPeople?: string[]
  unseen?: boolean
  noSlow?: boolean
  noSad?: boolean
  noMoods?: string[]
  onlyMoods?: string[]
  minRating?: number
  minVotes?: number
  watchlistOnly?: boolean
  /** Só o que temos (#500): the services asked, or none for the Casa's. */
  onlyOurs?: { services?: number[] }
  seriesOrder?: (typeof SERIES_ORDER_CHOICES)[SeriesOrderChoice]
  /** The Casa the form was filled from (#489), by slug. */
  household?: string
}

/** Why not, in `?erro=`. */
export const SESSION_REQUEST_REFUSALS = [
  // "Ler" with no sentence, or one longer than the engine reads.
  'frase',
  'frase-longa',
  // Nobody checked.
  'presentes',
  // "De fulano" with no Pessoa, or one who is not among the Presentes.
  'de',
  // A number field holds something else, or out of its range.
  'quantos',
  'duracao',
  'anos',
  'crianca',
  // A Nota mínima off the engine's steps, or votes out of its range (#648).
  'nota',
  'votos',
  // "Parecido com" holds something that is not an IMDb id, or a film the
  // Catálogo does not have.
  'parecido',
  // "Com" holds something that is not a Wikidata id, or a person with no
  // film in the Catálogo (#650).
  'com',
  // Só o que temos with no service marked and no Casa to take them from.
  'servicos',
  // A Pessoa the engine does not know (removed since the page loaded).
  'pessoa',
  // Another value the engine refused.
  'pedido',
  // "Salvar como Programa" (#635): no name, a name taken, nothing marked.
  ...PROGRAM_SAVE_REFUSALS,
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
  'falha',
] as const
export type SessionRequestRefusal = (typeof SESSION_REQUEST_REFUSALS)[number]

export const isSessionRequestRefusal = within(SESSION_REQUEST_REFUSALS)

class Refused extends Error {
  constructor(readonly refusal: SessionRequestRefusal) {
    super(refusal)
  }
}

/** A whole number in [min, max] or absent; anything else is `refusal`. */
function integer(
  form: FormData,
  name: string,
  [min, max]: readonly [number, number],
  refusal: SessionRequestRefusal,
): number | undefined {
  const text = field(form, name)
  if (text === undefined) return undefined
  const value = /^\d+$/.test(text) ? Number(text) : Number.NaN
  if (!(value >= min && value <= max)) throw new Refused(refusal)
  return value
}

/** The items of a list field, separated by commas, each trimmed, the empty
 * ones left out; undefined when none. */
function list(form: FormData, name: string): string[] | undefined {
  const items = (field(form, name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '')
  return items.length > 0 ? items : undefined
}

/** The words of a repeated field whose values may be lists too: the
 * "Nada de" chips, or the older comma list (#346). */
const chips = (form: FormData, name: string): string[] | undefined => {
  const items = all(form, name).flatMap((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item !== ''),
  )
  return items.length > 0 ? [...new Set(items)] : undefined
}

/** The Climas asked for: the "Só de" ones pull the order too (#444). */
const moodsOf = (form: FormData): string[] => [
  ...new Set([...all(form, 'climas'), ...(chips(form, 'so-climas') ?? [])]),
]

const checked = (form: FormData, name: string) =>
  form.get(name) === 'sim' || undefined

const IMDB_ID = /^tt\d+$/

/** Só o que temos (#500): the services marked, or none for the Casa's
 * (`{}`); nothing with the chip off. A value that is not an id is left
 * out. */
function onlyOursOf(form: FormData): SessionRequestForm['onlyOurs'] {
  if (!checked(form, 'so-o-que-temos')) return undefined
  const services = [
    ...new Set(
      all(form, 'servico')
        .filter((id) => /^[1-9]\d{0,8}$/.test(id))
        .map(Number),
    ),
  ]
  return services.length > 0 ? { services } : {}
}

/** Só o que temos asked with no service: a refusal unless a Casa gives
 * them (`household`). */
const missingServices = (
  asked: Pick<SessionRequestForm, 'onlyOurs' | 'household'>,
) =>
  asked.onlyOurs !== undefined && !asked.onlyOurs.services && !asked.household

function attendeesAndRule(form: FormData) {
  const attendees = all(form, 'presentes')
  if (attendees.length === 0) throw new Refused('presentes')
  const rule =
    RULE_CHOICES[oneOf(ruleChoices, field(form, 'regra')) ?? 'padrao']
  if (rule !== 'by') return { attendees, rule }
  const by = field(form, 'de')
  if (by === undefined || !attendees.includes(by)) throw new Refused('de')
  return { attendees, rule, by }
}

const YEARS = [1870, 2100] as const

/** The Nota mínima's choices (#648), the engine's steps above the floor:
 * 7 is the floor every film already has. */
export const MIN_RATINGS = [7.5, 8, 8.5, 9, 9.5] as const

/** The votes' range (#648), the engine's. */
const MIN_VOTES_RANGE = [1000, 1_000_000] as const

/** The Nota mínima chosen, one of `MIN_RATINGS`, or `nota`. */
function minRating(form: FormData): number | undefined {
  const text = field(form, 'nota-minima')
  if (text === undefined) return undefined
  const value = Number(text)
  if (!MIN_RATINGS.some((rating) => rating === value)) throw new Refused('nota')
  return value
}

function years(form: FormData) {
  const since = integer(form, 'desde', YEARS, 'anos')
  const until = integer(form, 'ate', YEARS, 'anos')
  if (since !== undefined && until !== undefined && since > until)
    throw new Refused('anos')
  return { since, until }
}

function similar(form: FormData) {
  const ids = list(form, 'parecido')
  if (ids?.some((id) => !IMDB_ID.test(id))) throw new Refused('parecido')
  return ids
}

const QID = /^Q\d+$/

/** The people of the Com fulano (#650): Wikidata ids, each once. */
function withPeople(form: FormData) {
  const ids = list(form, 'com')
  if (ids?.some((id) => !QID.test(id))) throw new Refused('com')
  return ids && [...new Set(ids)]
}

/** The Série na ordem asked for; nothing for the default mode, which the
 * engine applies by itself, or for a value the form does not offer. */
function seriesOrder(form: FormData) {
  const choice = oneOf(seriesOrderChoices, field(form, 'serie'))
  return choice === undefined || choice === DEFAULT_SERIES_ORDER_CHOICE
    ? undefined
    : SERIES_ORDER_CHOICES[choice]
}

/** Drops the absent fields, so the request holds only what was asked. */
const present = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T

/** The request and the Restrições: what the form asks besides who and
 * the Regra. */
const contextOf = (form: FormData): SessionRequestEditForm =>
  present({
    moods: moodsOf(form),
    count: integer(form, 'quantos', [1, 50], 'quantos'),
    request: field(form, 'pedido'),
    maxDuration: integer(form, 'duracao', [1, 1000], 'duracao'),
    ...years(form),
    language: field(form, 'idioma'),
    child: integer(form, 'crianca', [0, MAX_CHILD_AGE], 'crianca'),
    triggers: list(form, 'gatilhos'),
    similar: similar(form),
    withPeople: withPeople(form),
    unseen: checked(form, 'sem-ja-visto'),
    noSlow: checked(form, 'sem-lento'),
    noSad: checked(form, 'sem-tristeza'),
    noMoods: chips(form, 'sem-climas'),
    onlyMoods: chips(form, 'so-climas'),
    minRating: minRating(form),
    minVotes: integer(form, 'votos-minimos', MIN_VOTES_RANGE, 'votos'),
    watchlistOnly: checked(form, 'so-das-listas'),
    onlyOurs: onlyOursOf(form),
    seriesOrder: seriesOrder(form),
  })

function read(form: FormData): SessionRequestForm {
  const asked = present({
    ...attendeesAndRule(form),
    ...contextOf(form),
    household: field(form, 'casa'),
  })
  if (missingServices(asked)) throw new Refused('servicos')
  return asked
}

/** The form as the engine's request, or why the page refuses it. The
 * engine still checks what it alone knows (the Pessoas, the Catálogo). */
export function parseSessionRequest(
  form: FormData,
): { ok: SessionRequestForm } | { refused: SessionRequestRefusal } {
  try {
    return { ok: read(form) }
  } catch (error) {
    if (error instanceof Refused) return { refused: error.refusal }
    throw error
  }
}

/** What the edit form of an open Session asks (#372): the request and the
 * Restrições, with no Presentes nor Regra (the engine's
 * `SessionRequestEdit`). */
export type SessionRequestEditForm = Omit<
  SessionRequestForm,
  'attendees' | 'rule' | 'by' | 'household'
>

/** The edit form as the engine's edit, or why the page refuses it. */
export function parseSessionEdit(
  form: FormData,
): { ok: SessionRequestEditForm } | { refused: SessionRequestRefusal } {
  const parsed = parseRestrictions(form)
  if ('ok' in parsed && missingServices(parsed.ok))
    return { refused: 'servicos' }
  return parsed
}

/** A field's value, or undefined where the form would refuse it. */
function loose<A>(value: () => A): A | undefined {
  try {
    return value()
  } catch (error) {
    if (error instanceof Refused) return undefined
    throw error
  }
}

/** The form as the Dono left it, for "Ler" to fill on top: every field she
 * set, refusing nothing; a number that would be refused is left out, and
 * sending the form says why. */
export function draftOf(form: FormData): Partial<SessionRequestForm> {
  return present({
    attendees: all(form, 'presentes'),
    rule: RULE_CHOICES[oneOf(ruleChoices, field(form, 'regra')) ?? 'padrao'],
    by: field(form, 'de'),
    moods: moodsOf(form),
    count: loose(() => integer(form, 'quantos', [1, 50], 'quantos')),
    request: field(form, 'pedido'),
    maxDuration: loose(() => integer(form, 'duracao', [1, 1000], 'duracao')),
    since: loose(() => integer(form, 'desde', YEARS, 'anos')),
    until: loose(() => integer(form, 'ate', YEARS, 'anos')),
    language: field(form, 'idioma'),
    child: loose(() => integer(form, 'crianca', [0, MAX_CHILD_AGE], 'crianca')),
    triggers: list(form, 'gatilhos'),
    similar: list(form, 'parecido'),
    withPeople: loose(() => withPeople(form)),
    unseen: checked(form, 'sem-ja-visto'),
    noSlow: checked(form, 'sem-lento'),
    noSad: checked(form, 'sem-tristeza'),
    noMoods: chips(form, 'sem-climas'),
    onlyMoods: chips(form, 'so-climas'),
    minRating: loose(() => minRating(form)),
    minVotes: loose(() =>
      integer(form, 'votos-minimos', MIN_VOTES_RANGE, 'votos'),
    ),
    watchlistOnly: checked(form, 'so-das-listas'),
    onlyOurs: onlyOursOf(form),
    seriesOrder: seriesOrder(form),
    household: field(form, 'casa'),
  })
}

/** The Restrições of a form, refusing what Nova Sessão refuses but Só o
 * que temos with no service: a Casa's Padrões (#500) take the Casa's. */
export function parseRestrictions(
  form: FormData,
): { ok: SessionRequestEditForm } | { refused: SessionRequestRefusal } {
  try {
    return { ok: contextOf(form) }
  } catch (error) {
    if (error instanceof Refused) return { refused: error.refusal }
    throw error
  }
}
