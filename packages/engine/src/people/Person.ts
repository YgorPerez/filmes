import { Clock, Effect } from 'effect'
import {
  pyFormatG,
  isIsoDate,
  pyParseFloat,
  pythonError,
  casefold,
  PY_SPACE_CLASS,
  pyRstrip,
  pySplitlines,
  pyStrip,
} from '../compat/text.ts'
import type { Level, Link } from '../evidence/ruler.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { YamlMapping, YamlValue } from '../data/yaml.ts'
import type { ChoiceSettings } from '../recommendation/choice-settings.ts'
import type { TraktEdit } from './trakt-edits.ts'
import type { PlaybackProfile } from './audio-profile.ts'
import type { WatchlistEntry } from './people.ts'
import type { TitleNames } from '../catalog/title-names.ts'

// people/<slug>.md has English frontmatter and a Portuguese body (ADR 0002).
// SECTIONS preserves free text alongside the structured lines. Editing a
// watch keeps its fato_id, including a migrated Diário entry's original id.
// Pairwise Notas stay weak and outside her scale. Group picks seed MovieLens.

/** Legacy Ajuste links in error message order (#1300). */
export const LINKS = [
  'director',
  'writer',
  'cast',
  'series',
  'genre',
  'cinematography',
  'producer',
  'creator',
] as const satisfies readonly Link[]

/** An old Ajuste's nível [level]; `normal` is never written to the file. */
export const LEVELS = [
  'none',
  'low',
  'normal',
  'high',
] as const satisfies readonly Level[]

/** How a Declarado or a Relato feels about its target. */
export const STATEMENT_REACTIONS = ['love', 'like', 'dislike', 'hate'] as const
export type StatementReaction = (typeof STATEMENT_REACTIONS)[number]

/** A step of the Guia de início [setup guide] of the home (#143), in the
 * order the home shows them. */
export const SETUP_STEPS = ['taste', 'import', 'connector'] as const
export type SetupStep = (typeof SETUP_STEPS)[number]

/** Skipped this many times, an open question leaves the list. */
export const SKIPS_TO_DROP = 2

export interface Veto {
  readonly text: string
  /** A film (tt...), an entity (Q...) or a tag group. */
  readonly target: string
  readonly label: string
  readonly date: string
  readonly edited?: string
}

/** Folded into her link weights on the next save (#1300). */
export interface Adjustment {
  readonly link: Link
  readonly level: Exclude<Level, 'normal'>
  readonly date: string
}

export interface OpenQuestion {
  readonly text: string
  /** The last time it was skipped. */
  readonly date: string
  readonly skips: number
  /** An entity (Q...) or a tag group. */
  readonly subject: string | null
  readonly label: string | null
}

/** A Declarado [stated] or a Relato [report]: a line of the body. */
export interface Statement {
  readonly date: string
  readonly source: string
  readonly specific: boolean
  readonly text: string
  readonly reaction: StatementReaction | null
  /** A film (tt...) or an entity (Q...). */
  readonly target: string | null
  readonly label: string | null
  readonly edited?: string
}

/** A Já visto [seen] said on the spot, with the Nota when she gave one: a
 * line of `## Já vistos`. */
export interface Seen {
  readonly date: string
  readonly source: string
  /** A film (tt...). */
  readonly target: string
  readonly label: string
  /** On the scale of 0,5 to 5. */
  readonly rating: number | null
  /** The Nota came from an answer to the Perguntas par a par (#181). */
  readonly pairwise?: boolean
  /** The day she watched it (#1742); absent: she does not remember. */
  readonly watched?: string
  /** She had seen it before this first watch in the app (#1742). */
  readonly rewatch?: true
  /** "Só eu" (#1742): only she sees the watch. */
  readonly private?: true
  /** What she wrote has a spoiler (#1742). */
  readonly spoiler?: true
  /** What she thought of it, "o que achou" (#1742). */
  readonly text?: string
  /** The Diário entry it was (#1744): its fato_id and target are the entry's. */
  readonly entry?: string
  readonly edited?: string
}

/** A snapshot of a group from film_groups.toml. */
export interface GroupPick {
  readonly date: string
  readonly source: string
  /** The group's key in `film_groups.toml`. */
  readonly group: string
  /** The group's name, as it was. */
  readonly label: string
  /** Its films (tt...), in order. */
  readonly films: readonly string[]
}

/** Where she stopped an Episode of a series that is not the last she played (#3993). */
export interface EpisodePlace {
  readonly episode: string
  readonly household: string
  readonly position: number
  readonly at?: number
  readonly duration?: number
}

/** The fields of a Pessoa's file this version does not know: at the top and
 * inside `audio_profile`. */
export interface UnknownFields {
  readonly front: YamlMapping
  readonly audioProfile: YamlMapping
}

export interface Person {
  readonly slug: string
  readonly name: string
  readonly aliases: readonly string[]
  readonly owner: boolean
  readonly email: string | null
  readonly admin: boolean
  readonly vetoes: readonly Veto[]
  readonly adjustments: readonly Adjustment[]
  readonly openQuestions: readonly OpenQuestion[]
  readonly imports: readonly YamlValue[]
  readonly skippedSetup: readonly SetupStep[]
  readonly watchlist: readonly WatchlistEntry[]
  readonly profile: Profile
  readonly settings?: ChoiceSettings
  readonly audioProfile?: PlaybackProfile
  /** The names of a title she chose to read (#4187); absent without a choice. */
  readonly titleNames?: TitleNames
  /** What a newer version wrote in her file and this one does not know, kept
   * as it is for that version to read again (#5081). */
  readonly unknown?: UnknownFields
  /** The Avatar she chose from the gallery (#1951), by its id. */
  readonly avatar?: string
  readonly birthYear?: number
  readonly swipeTutorial?: string
  readonly swipeTutorialVersion?: string
  /** Receipts and progress commit with her history (ADR 0014). */
  readonly playbackRatings?: ReadonlyMap<string, number>
  readonly playbackEvents?: readonly string[]
  readonly playbackPositions?: readonly {
    episode?: string
    completed?: boolean
    at?: number
    duration?: number
    dismissed?: boolean
    checkpoint?: string
    film: string
    household: string
    position: number
    revision: number
    /** The series' other Episodes, 0 for one she finished. */
    places?: readonly EpisodePlace[]
  }[]
  readonly traktEdits?: readonly TraktEdit[]
  /** Private to this viewer, never written to the shared session. */
  readonly hiddenSessions?: readonly string[]
  /** Works hidden only from Home, independent of playback in any Casa. */
  readonly hiddenProgress?: ReadonlyMap<string, number>
  readonly body: string
}

/** The oldest child the `child` Restrição takes (its `MAX_CHILD_AGE`). */
export const CHILD_AGE_MAX = 17

export const finderSource = 'Finder TV'
export function restoreProgress(person: Person, work: string): Person {
  if (!person.hiddenProgress?.has(work)) return person
  const hiddenProgress = new Map(person.hiddenProgress)
  hiddenProgress.delete(work)
  return { ...person, hiddenProgress }
}

export const onlineRating = (person: Person, key: string) =>
  Effect.map(Clock.currentTimeMillis, (at) => ({
    ...person,
    playbackRatings: new Map(person.playbackRatings).set(key, at),
  }))

/** The age she has surely turned by `today`; null from 18 on, or with no
 * year. */
export const childAgeOn = (
  birthYear: number | undefined,
  today: string,
): number | null => {
  if (birthYear === undefined) return null
  const age = Math.max(0, Number(today.slice(0, 4)) - birthYear - 1)
  return age > CHILD_AGE_MAX ? null : age
}

/** The Perfil's switch, as her file keeps it. */
export interface Profile {
  readonly public: boolean
  /** "Mostrar meu Histórico no Perfil" (#1743): her whole Histórico (imports included) and her watched marks show to others,
   * on the Perfil and in the Feed; on unless `profile.show_history` (or the old `show_watched` of #1677) is `false`. Off,
   * the Perfil stays open, with her Listas and the rest. */
  readonly showHistory: boolean
}

/** The same open question: the same subject when both have one; otherwise
 * the same text, ignoring case. */
export const sameQuestion = (a: OpenQuestion, b: OpenQuestion): boolean =>
  a.subject && b.subject
    ? a.subject === b.subject
    : casefold(a.text) === casefold(b.text)

/** Two field values equal; a list, item by item. */
const sameValue = (x: unknown, y: unknown): boolean =>
  Array.isArray(x) && Array.isArray(y)
    ? x.length === y.length && x.every((item, i) => item === y[i])
    : x === y

/** Python's `==` on the frozen dataclasses: every field equal. */
const equal = <A extends object>(a: A, b: A): boolean =>
  (Object.keys(a) as Array<keyof A>).every((key) =>
    sameValue(a[key], b[key]),
  ) && Object.keys(a).length === Object.keys(b).length

// --- body lines ----------------------------------------------------------

/** The words of a reaction in the body, which stays Portuguese. */
const REACTION_WORDS: Readonly<Record<StatementReaction, string>> = {
  love: 'ama',
  like: 'gosta de',
  dislike: 'não gosta de',
  hate: 'odeia',
}

const REACTION_BY_WORDS: ReadonlyMap<string, StatementReaction | null> =
  new Map([
    ...Object.entries(REACTION_WORDS).map(
      ([reaction, words]) => [words, reaction as StatementReaction] as const,
    ),
    ['sobre', null],
  ])

const NOT_SPACE_OR_PARENS = `[^()${PY_SPACE_CLASS}]`

const STATEMENT_LINE = new RegExp(
  '^- (?<date>[0-9]{4}-[0-9]{2}-[0-9]{2}) · (?<source>.+?) · (?<specificity>específico|genérico)' +
    `(?: · (?<reaction>ama|gosta de|não gosta de|odeia|sobre) (?<label>.+?) \\((?<target>${NOT_SPACE_OR_PARENS}+)\\))?` +
    ' · "(?<text>.*)"(?: · editado (?<edited>[0-9]{4}-[0-9]{2}-[0-9]{2}))?$',
  'u',
)

const SEEN_LINE = new RegExp(
  `^- (?<date>[0-9]{4}-[0-9]{2}-[0-9]{2}) · (?<source>.+?) · (?<label>.+?) \\((?<target>tt${NOT_SPACE_OR_PARENS}+)\\)` +
    '(?: · nota (?<rating>\\p{Nd}+(?:,\\p{Nd}+)?)(?<pairwise> · par a par)?)?' +
    '(?: · visto em (?<watched>[0-9]{4}-[0-9]{2}-[0-9]{2}))?' +
    '(?<rewatch> · já tinha visto)?(?<private> · só eu)?(?<spoiler> · spoiler)?' +
    '(?: · achou (?<text>"(?:[^"\\\\]|\\\\.)*"))?' +
    '(?: · diário (?<entry>[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]+))?' +
    '(?: · editado (?<edited>[0-9]{4}-[0-9]{2}-[0-9]{2}))?$',
  'u',
)

const GROUP_PICK_LINE = new RegExp(
  `^- (?<date>[0-9]{4}-[0-9]{2}-[0-9]{2}) · (?<source>.+?) · (?<label>.+?) \\((?<group>${NOT_SPACE_OR_PARENS}+)\\)` +
    ` · (?<films>tt[0-9]+(?:, tt[0-9]+)*)$`,
  'u',
)

/** The body line of a Declarado or a Relato. */
export const statementLine = (s: Statement): string => {
  const fields = [s.date, s.source, s.specific ? 'específico' : 'genérico']
  if (s.target) {
    const words = s.reaction ? REACTION_WORDS[s.reaction] : 'sobre'
    fields.push(`${words} ${s.label} (${s.target})`)
  }
  fields.push(`"${s.text}"`)
  if (s.edited !== undefined) fields.push(`${EDITED_MARK} ${s.edited}`)
  return `- ${fields.join(' · ')}`
}

/** The end of a pairwise answer's Nota line. */
const PAIRWISE_MARK = 'par a par'

/** Before the day of an item's last edit, at the end of its line. */
const EDITED_MARK = 'editado'

/** The body line of a Já visto. */
export const seenLine = (s: Seen): string => {
  const fields = [s.date, s.source, `${s.label} (${s.target})`]
  if (s.rating !== null)
    fields.push(`nota ${pyFormatG(s.rating).replace('.', ',')}`)
  if (s.rating !== null && s.pairwise === true) fields.push(PAIRWISE_MARK)
  if (s.watched !== undefined) fields.push(`visto em ${s.watched}`)
  if (s.rewatch === true) fields.push('já tinha visto')
  if (s.private === true) fields.push('só eu')
  if (s.spoiler === true) fields.push('spoiler')
  if (s.text !== undefined) fields.push(`achou ${JSON.stringify(s.text)}`)
  if (s.entry !== undefined) fields.push(`diário ${s.entry}`)
  if (s.edited !== undefined) fields.push(`${EDITED_MARK} ${s.edited}`)
  return `- ${fields.join(' · ')}`
}

/** The body line of an Escolha de grupo. */
const groupPickLine = (p: GroupPick): string =>
  `- ${[p.date, p.source, `${p.label} (${p.group})`, p.films.join(', ')].join(' · ')}`

type Groups = Readonly<Record<string, string | undefined>>

const statement = (g: Groups): Statement => ({
  date: g.date ?? '',
  source: g.source ?? '',
  specific: g.specificity === 'específico',
  text: g.text ?? '',
  reaction:
    g.reaction === undefined
      ? null
      : (REACTION_BY_WORDS.get(g.reaction) ?? null),
  target: g.target ?? null,
  label: g.label ?? null,
  ...(g.edited === undefined ? {} : { edited: g.edited }),
})

const seen = (g: Groups): Seen => ({
  date: g.date ?? '',
  source: g.source ?? '',
  target: g.target ?? '',
  label: g.label ?? '',
  rating:
    g.rating === undefined ? null : pyParseFloat(g.rating.replace(',', '.')),
  ...(g.pairwise === undefined ? {} : { pairwise: true }),
  ...(g.watched === undefined ? {} : { watched: g.watched }),
  ...(g.rewatch === undefined ? {} : { rewatch: true as const }),
  ...(g.private === undefined ? {} : { private: true as const }),
  ...(g.spoiler === undefined ? {} : { spoiler: true as const }),
  ...(g.text === undefined ? {} : { text: JSON.parse(g.text) as string }),
  ...(g.entry === undefined ? {} : { entry: g.entry }),
  ...(g.edited === undefined ? {} : { edited: g.edited }),
})

/** The Já visto a body line holds, or null when the line is out of the format. */
export const seenOfLine = (line: string): Seen | null => {
  const match = SEEN_LINE.exec(line)
  return match?.groups && isIsoDate(match.groups.date ?? '')
    ? seen(match.groups)
    : null
}

/** Every group of `GROUP_PICK_LINE` is in a line it matched. */
const groupPick = (g: Groups): GroupPick => ({
  date: g.date!,
  source: g.source!,
  group: g.group!,
  label: g.label!,
  films: g.films!.split(', '),
})

// --- sections --------------------------------------------------------------

interface SectionItems {
  readonly vetoes: Veto
  readonly open_questions: OpenQuestion
  readonly stated: Statement
  readonly reports: Statement
  readonly seen: Seen
  readonly group_picks: GroupPick
}

/** Where a kind of item lives in the file. */
export type Section = keyof SectionItems
export type SectionItem<S extends Section> = SectionItems[S]

interface SectionRules<A> {
  readonly read: (person: Person) => Effect.Effect<readonly A[], EngineError>
  /** The person with the item, or null when it was already there. */
  readonly add: (
    person: Person,
    item: A,
  ) => Effect.Effect<Person | null, EngineError>
  readonly remove: (
    person: Person,
    item: A,
  ) => Effect.Effect<Person, EngineError>
  /** The person with `next` where `item` was. */
  readonly replace: (
    person: Person,
    item: A,
    next: A,
  ) => Effect.Effect<Person, EngineError>
}

const notFound = () =>
  Effect.die(pythonError('ValueError', 'list.remove(x): x not in list'))

/** Removes the first item equal to `item`, as `list.remove`. */
const without = <A extends object>(
  items: readonly A[],
  item: A,
): Effect.Effect<A[]> => {
  const index = items.findIndex((other) => equal(other, item))
  if (index === -1) return notFound()
  return Effect.succeed(items.filter((_, i) => i !== index))
}

/** `next` in the place of the first item equal to `item`. */
const swapped = <A extends object>(
  items: readonly A[],
  item: A,
  next: A,
): Effect.Effect<A[]> => {
  const index = items.findIndex((other) => equal(other, item))
  if (index === -1) return notFound()
  return Effect.succeed(items.map((it, i) => (i === index ? next : it)))
}

const vetoes: SectionRules<Veto> = {
  read: (person) => Effect.succeed(person.vetoes),
  // One per target.
  add: (person, veto) =>
    Effect.succeed(
      person.vetoes.some((v) => v.target === veto.target)
        ? null
        : { ...person, vetoes: [...person.vetoes, veto] },
    ),
  remove: (person, veto) =>
    Effect.map(without(person.vetoes, veto), (rest) => ({
      ...person,
      vetoes: rest,
    })),
  replace: (person, veto, next) =>
    Effect.map(swapped(person.vetoes, veto, next), (vetoes) => ({
      ...person,
      vetoes,
    })),
}

const openQuestions: SectionRules<OpenQuestion> = {
  read: (person) => Effect.succeed(person.openQuestions),
  // One per subject (or per text, without one).
  add: (person, question) =>
    Effect.succeed(
      person.openQuestions.some((q) => sameQuestion(q, question))
        ? null
        : { ...person, openQuestions: [...person.openQuestions, question] },
    ),
  remove: (person, question) =>
    Effect.map(without(person.openQuestions, question), (rest) => ({
      ...person,
      openQuestions: rest,
    })),
  replace: (person, question, next) =>
    Effect.map(swapped(person.openQuestions, question, next), (list) => ({
      ...person,
      openQuestions: list,
    })),
}

/** [line index, item] of each line of the `## <title>` section; a line out
 * of format fails naming the file and the line. */
const indexedLines = <A>(
  person: Person,
  title: string,
  format: RegExp,
  item: (groups: Groups) => A,
): Effect.Effect<ReadonlyArray<readonly [number, A]>, EngineError> =>
  Effect.suspend(() => {
    const heading = casefold(title)
    const found: Array<readonly [number, A]> = []
    let current: string | null = null
    const lines = pySplitlines(person.body)
    for (const [i, text] of lines.entries()) {
      if (text.startsWith('#')) {
        current = casefold(pyStrip(text.replace(/^#+/, '')))
        continue
      }
      if (current !== heading || !text.startsWith('- ')) continue
      const match = format.exec(pyRstrip(text))
      if (!match?.groups || !isIsoDate(match.groups.date ?? ''))
        return Effect.fail(
          engineError(
            'invalid_data',
            `people/${person.slug}.md, linha ${i + 1} do corpo: ${title.slice(0, -1)} fora do formato: ${text}`,
          ),
        )
      found.push([i, item(match.groups)])
    }
    return Effect.succeed(found)
  })

/** The body with `added` as the last line of the `## <title>` section,
 * which goes at the end when missing. */
const withLine = (body: string, title: string, added: string): string => {
  const lines = pySplitlines(body)
  const titleLine = `## ${title}`
  if (!lines.includes(titleLine)) {
    while (lines.length > 0 && pyStrip(lines.at(-1) ?? '') === '') lines.pop()
    lines.push(...(lines.length > 0 ? [''] : []), titleLine, '', added)
  } else {
    const start = lines.indexOf(titleLine) + 1
    let end = lines.findIndex((l, i) => i >= start && l.startsWith('#'))
    if (end === -1) end = lines.length
    let last = start
    for (let i = start; i < end; i++)
      if (pyStrip(lines[i] ?? '') !== '') last = i
    lines.splice(last + 1, 0, added)
  }
  return `${lines.join('\n')}\n`
}

/** A `## <title>` section of the body, one item per line in its format. */
const bodySection = <A extends object>(
  title: string,
  format: RegExp,
  item: (groups: Groups) => A,
  line: (item: A) => string,
): SectionRules<A> => {
  const indexed = (person: Person) => indexedLines(person, title, format, item)

  const read = (person: Person) =>
    Effect.map(indexed(person), (found) => found.map(([, it]) => it))

  /** The body with `edit` applied to the line of `item`. */
  const atLine = (
    person: Person,
    item: A,
    edit: (lines: string[], index: number) => void,
  ) =>
    Effect.flatMap(indexed(person), (found) => {
      const at = found.find(([, it]) => equal(it, item))
      if (!at)
        return Effect.die(pythonError('ValueError', 'item not in section'))
      const lines = pySplitlines(person.body)
      edit(lines, at[0])
      return Effect.succeed({ ...person, body: `${lines.join('\n')}\n` })
    })

  return {
    read,
    add: (person, added) =>
      Effect.map(read(person), (present) =>
        present.some((it) => equal(it, added))
          ? null
          : { ...person, body: withLine(person.body, title, line(added)) },
      ),
    remove: (person, removed) =>
      atLine(person, removed, (lines, index) => lines.splice(index, 1)),
    replace: (person, item, next) =>
      atLine(person, item, (lines, index) => {
        lines[index] = line(next)
      }),
  }
}

const SECTIONS: { readonly [S in Section]: SectionRules<SectionItems[S]> } = {
  vetoes,
  open_questions: openQuestions,
  stated: bodySection('Declarados', STATEMENT_LINE, statement, statementLine),
  reports: bodySection('Relatos', STATEMENT_LINE, statement, statementLine),
  seen: bodySection('Já vistos', SEEN_LINE, seen, seenLine),
  group_picks: bodySection(
    'Escolhas de grupo',
    GROUP_PICK_LINE,
    groupPick,
    groupPickLine,
  ),
}

/** The items of a section. A body line out of format is `invalid_data`. */
export const items = <S extends Section>(
  person: Person,
  section: S,
): Effect.Effect<readonly SectionItems[S][], EngineError> =>
  SECTIONS[section].read(person)

/** The person with the item in the section (a missing body section is
 * created at the end), and whether it was not there yet. */
export const addItem = <S extends Section>(
  person: Person,
  section: S,
  item: SectionItems[S],
): Effect.Effect<
  { readonly person: Person; readonly added: boolean },
  EngineError
> =>
  Effect.map(SECTIONS[section].add(person, item), (updated) => ({
    person: updated ?? person,
    added: updated !== null,
  }))

/** The person without the item. A body section stays, even empty. An item
 * that is not there is a defect, as in Python. */
export const removeItem = <S extends Section>(
  person: Person,
  section: S,
  item: SectionItems[S],
): Effect.Effect<Person, EngineError> => SECTIONS[section].remove(person, item)

/** The person with `next` in the place of `item`, in the same section and
 * line. An item that is not there is a defect, as in `removeItem`. */
export const replaceItem = <S extends Section>(
  person: Person,
  section: S,
  item: SectionItems[S],
  next: SectionItems[S],
): Effect.Effect<Person, EngineError> =>
  SECTIONS[section].replace(person, item, next)

/** Keeps a skipped question, counting the skip when it was already open
 * (`pessoas.pular`): the question with its new count, and whether it left
 * the list (skipped for the second time). */
export const skipQuestion = (
  person: Person,
  question: OpenQuestion,
): {
  readonly person: Person
  readonly question: OpenQuestion
  readonly dropped: boolean
} => {
  const index = person.openQuestions.findIndex((q) => sameQuestion(q, question))
  const previous = person.openQuestions[index]
  if (previous === undefined)
    return {
      person: { ...person, openQuestions: [...person.openQuestions, question] },
      question,
      dropped: false,
    }
  // The subject comes from either: it may have been skipped without one.
  const [subject, label] = previous.subject
    ? [previous.subject, previous.label]
    : [question.subject, question.label]
  const current: OpenQuestion = {
    text: previous.text,
    date: question.date,
    skips: previous.skips + 1,
    subject,
    label,
  }
  const dropped = current.skips >= SKIPS_TO_DROP
  const openQuestions = dropped
    ? person.openQuestions.filter((_, i) => i !== index)
    : person.openQuestions.map((q, i) => (i === index ? current : q))
  return { person: { ...person, openQuestions }, question: current, dropped }
}
