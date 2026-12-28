import { withNames, shownNames } from '../catalog/title.ts'
import { LEFT_TEXT } from '../recommendation/vetoes.ts'
import { animeOf } from '../catalog/title-kind.ts'
import { presenteName } from '../sessions/history.ts'
import {
  likedLine,
  likesThrough,
  lowerLabel,
  NEUTRAL,
  runLink,
  withoutYear,
  type EntityLink,
  filmHeader,
  headerGenres,
  firstSentence,
} from '../recommendation/header.ts'
import { Effect } from 'effect'
import { linkGroupOf, type LinkDetail } from '../evidence/link-group.ts'
import {
  pyFixed,
  pyRepr,
  pyRound,
  casefold,
  pyStrip,
  pyInt,
} from '../compat/text.ts'
import { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
  formatRating,
} from '../data/yaml.ts'
import { reasonOrigin, toHer, toOthers } from '../evidence/reasons.ts'
import type { Strength } from '../evidence/ruler.ts'
import {
  listText,
  OWN_SCALE_PLURAL,
  SEED_PLURALS,
  type PluralWording,
} from '../evidence/wording.ts'
import {
  HIGH_RATINGS_PLURAL,
  SEEN_PLURAL,
  WATCHLIST_PLURALS,
} from '../recommendation/signals/index.ts'
import {
  CAUTIOUS_BET_REASON,
  catalogFilm,
  catalogFilms,
  predictionConfidence,
  type ConfidenceWeights,
} from '../recommendation/candidates.ts'
import { showLine, seasonsByShow } from '../catalog/search.ts'
import type { StoredConstraint } from '../recommendation/constraints.ts'
import {
  askedConstraintLabel,
  unseenOff,
  unseenText,
  type UnseenBefore,
} from '../recommendation/constraints/index.ts'
import {
  childRatingOf,
  type ChildRating,
} from '../recommendation/constraints/filters.ts'
import { readMoods } from '../recommendation/preferences.ts'
import {
  panelSliders,
  withoutRetired,
  type Panel,
  presets,
} from '../recommendation/programs.ts'
import { nominatedBy } from '../recommendation/kept.ts'
import {
  readLine,
  readLink,
  sameReason,
  type FilmReason,
  type ReasonKind,
  type ReasonLink,
} from '../recommendation/reason.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import {
  engineError,
  type EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import { Owner, Run } from '../runtime/Run.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { filmDetails, type FilmDetails } from '../catalog/film-details.ts'
import { reasonPictures } from '../catalog/reason-pictures.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  additionsOf,
  readableReactions,
  type Reaction,
} from '../sessions/facts.ts'
import { sessionOwner } from '../sessions/feedback.ts'
import {
  currentVersion,
  filmsInBody,
  isCautiousBet,
  isOpen,
  readSession,
  sessionDuration,
  sessionVersions,
  shownFilms,
  writeSession,
  type BodyEvidence,
  type BodyReason,
  type FilmInBody,
  asksRequest,
  storedNominations,
} from '../sessions/file.ts'
import { authorFor, storedKind } from '../sessions/directory.ts'
import {
  outsideRequestOf,
  shortfallText,
  storedShortfall,
  type Shortfall,
  storedWarnings,
} from '../sessions/shortfall.ts'
import {
  removedStrip,
  genreWords,
  saidInWords,
  type GenreWords,
} from './wording.ts'
import { tonightOf, type Tonight } from '../sessions/votes.ts'
import { personColors } from '../people/colors.ts'
import type {
  BillboardPerson,
  BillboardReason,
  BillboardReasons,
  BillboardRequest,
  BillboardDropped,
  BillboardEarlier,
  BillboardLine,
  BillboardPrediction,
  BillboardReaction,
  BillboardChosen,
  BillboardFilm,
  BillboardNotes,
  BillboardTonight,
  BillboardSection,
  Billboard,
  BillboardRequestInput,
  BillboardResult,
} from './model.ts'
/** The version's warnings, as the model carries them (#550). */
const warningsOf = (front: YamlMapping) => {
  const warnings = storedWarnings(yamlToJson(front.get('warnings') ?? null))
  return warnings.length > 0 ? { warnings } : {}
}

const IN_WORDS: Readonly<Record<number, string>> = {
  2: 'dois',
  3: 'três',
  4: 'quatro',
  5: 'cinco',
  6: 'seis',
  7: 'sete',
  8: 'oito',
  9: 'nove',
  10: 'dez',
}

/** How many Presentes have a reason for the film, in words (#1093,
 * #1296): "motivo para 1 dos 2"; alone, "com motivo" or "sem fato". */
const coverageText = (withFact: number, attendees: number): string => {
  if (attendees === 1) return withFact === 1 ? 'com motivo' : 'sem fato'
  if (withFact === 0) return 'sem fato de ninguém'
  if (withFact === attendees) return `motivo para os ${attendees}`
  return `motivo para ${withFact} dos ${attendees}`
}

const STRENGTH_ORDER: Readonly<Record<Strength | 'guess', number>> = {
  strong: 0,
  moderate: 1,
  weak: 2,
  guess: 3,
}

const get = (map: YamlValue | undefined, key: string): YamlValue | undefined =>
  isMapping(map) ? map.get(key) : undefined

/** A list field, or none: Python's `x.get(k) or []`. */
const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  value !== undefined && pyTruthy(value) && isSequence(value) ? value : []

/** A mapping list field, its items as maps. */
const mappings = (value: YamlValue | undefined): ReadonlyArray<YamlMapping> =>
  listOf(value).filter(isMapping)

/** A text field, or null when missing or empty. */
const textOf = (value: YamlValue | undefined): string | null =>
  value !== undefined && pyTruthy(value) ? pyStrValue(value) : null

/** The Painel a context kept, its steps off the default (#481). */
const storedPanel = (context: YamlValue | undefined): Panel => {
  const panel = get(context, 'panel')
  return panel !== undefined && isMapping(panel)
    ? withoutRetired(yamlToJson(panel) as Panel)
    : {}
}

const texts = (value: YamlValue | undefined): string[] =>
  listOf(value).map((v) => pyStrValue(v))

/** Python's `str.capitalize`, by code point. */
const capitalize = (text: string): string => {
  const [first = '', ...rest] = Array.from(text)
  return first.toUpperCase() + rest.join('').toLowerCase()
}

/** slug → the Presente as the Cartaz shows her (`_pessoas`). */
export const billboardPeople = (
  attendees: ReadonlyArray<string>,
  names: ReadonlyMap<string, string>,
  owner: string | null,
): ReadonlyArray<BillboardPerson> => {
  const listed = attendees.map((slug) => ({
    slug,
    name: presenteName(slug, names),
  }))
  const colors = personColors(attendees)
  return listed.map(({ slug, name }) => {
    const others = listed
      .filter((p) => p.slug !== slug)
      .map((p) => casefold(p.name))
    const chars = Array.from(name)
    let size = 1
    while (
      size < chars.length &&
      others.some((o) => o.startsWith(casefold(chars.slice(0, size).join(''))))
    )
      size++
    return {
      slug,
      name,
      label: slug === owner ? 'Você' : name,
      initial: capitalize(chars.slice(0, size).join('')),
      color: colors.get(slug) ?? 1,
      owner: slug === owner,
    }
  })
}

/** 7 is "7", 6.5 is "6,5" (`_numero`). */
const numberText = (value: number): string =>
  (Number.isInteger(value) ? String(value) : pyRepr(value)).replace('.', ',')

/** 7.25 is "7,2" (`_nota`). */
const oneDecimal = (value: number): string =>
  pyFixed(value, 1).replace('.', ',')

export const imdbRatingLabel = (rating: number): string => oneDecimal(rating)

/** The Notas previstas a version recorded for a film, in the Presentes'
 * order (#175). */
const predictionsOf = (
  item: YamlMapping | undefined,
  attendees: ReadonlyArray<string>,
  confidence?: ConfidenceWeights,
): BillboardPrediction[] => {
  const recorded = item?.get('predicted_rating')
  const numberOf = (value: YamlValue | undefined) =>
    value === undefined || value === null
      ? undefined
      : Number(yamlToJson(value))
  return attendees.flatMap((person) => {
    const prediction = get(recorded, person)
    const number = numberOf(get(prediction, 'value'))
    if (number === undefined) return []
    const raters = numberOf(get(prediction, 'raters'))
    const deviation = numberOf(get(prediction, 'deviation'))
    const residual = numberOf(get(prediction, 'residual'))
    return [
      {
        person,
        value: number,
        text: oneDecimal(number),
        ...(raters !== undefined && { raters }),
        ...(confidence !== undefined &&
          raters !== undefined &&
          deviation !== undefined && {
            confidence: predictionConfidence(
              {
                value: number,
                raters,
                deviation,
                ...(residual !== undefined && { residual }),
              },
              confidence,
            ).confidence,
          }),
      },
    ]
  })
}

/** Each Presente's stored Nota prevista beside her Reação to the chosen
 * film (#264). */
const reactionsOf = (
  predicted: ReadonlyArray<BillboardPrediction>,
  feedback: Told,
  attendees: ReadonlyArray<string>,
): BillboardReaction[] =>
  attendees.flatMap((person) => {
    const prediction = predicted.find((p) => p.person === person)
    const reaction = feedback.given.find((r) => r.person === person)
    if (prediction === undefined && reaction === undefined) return []
    const rating = reaction?.rating ?? null
    return [
      {
        person,
        predicted: prediction?.text ?? null,
        rating: rating === null ? null : formatRating(rating * 2),
        reaction: reaction?.reaction ?? null,
        comment: feedback.comments.get(person) ?? null,
      },
    ]
  })

/** The Feedback of a told Session: the chosen film, the reactions and
 * each Presente's comment. */
interface Told {
  readonly chosen: string
  readonly given: ReadonlyArray<Reaction>
  readonly comments: ReadonlyMap<string, string>
}

/** Each Presente's comment in the Feedback, by slug (#272). */
const feedbackComments = (front: YamlMapping): Map<string, string> => {
  const comments = new Map<string, string>()
  for (const reaction of mappings(get(front.get('feedback'), 'reactions'))) {
    const person = textOf(reaction.get('person'))
    const comment = textOf(reaction.get('comment'))
    if (person && comment) comments.set(person, comment)
  }
  return comments
}

/** 2_400 is "2 mil"; 1_250_000 is "1,2 mi" (`_votos`). */
export const votesText = (votes: number): string => {
  if (votes >= 1_000_000)
    return `${pyFixed(votes / 1e6, 1).replace('.', ',')} mi`
  if (votes >= 1000) return `${pyRound(votes / 1000)} mil`
  return String(votes)
}

/** Who the request is for, opening the shelf label: the one Presente's
 * label ("Você"), or "Vocês quatro". Contar says it the same
 * (`frontend/src/ui/billboard-request.ts`, #272). */
const requestWho = (
  people: ReadonlyArray<Pick<BillboardPerson, 'label'>>,
): string => {
  const only = people.length === 1 ? people[0] : undefined
  return only !== undefined
    ? only.label
    : `Vocês ${IN_WORDS[people.length] ?? people.length}`
}

/** The shelf label's parts that the Session's context gives: the
 * duration as its Restrição's label ("até 2h"), the Nota mínima (asked,
 * or `floor` when the request asked none; null leaves it out), the
 * Climas and the other Restrições the Dono asked for. The Cartaz and the
 * Link da Sessão say the request with it, the same words (#939). */
export const requestLabelParts = (
  front: YamlMapping,
  floor: string | null,
): string[] => {
  const context = front.get('context')
  const parts: string[] = []
  const max = get(context, 'max_duration')
  if (max !== undefined && pyTruthy(max))
    parts.push(
      askedConstraintLabel({
        name: 'duration',
        max_minutes: Number(yamlToJson(max)),
      }) ?? '',
    )
  // A stored Restrição that no longer exists (an old Session's no_repeat)
  // does not show, nor the one the Session turns on by itself
  // (`out_of_session`): the Dono did not ask for it (#277).
  const stored = mappings(get(context, 'constraints')).map(
    (item) => yamlToJson(item) as StoredConstraint,
  )
  // A Nota mínima asked (#648) says itself where the floor would.
  const asked = stored.find((item) => item.name === 'min_rating')
  const rating = asked ? askedConstraintLabel(asked) : floor
  if (rating !== null) parts.push(rating ?? '')
  parts.push(...texts(get(context, 'moods')))
  for (const item of stored) {
    if (item === asked) continue
    const label = askedConstraintLabel(item)
    if (label) parts.push(label)
  }
  return parts
}

/** The reading of the request (`_pedido`). The duration reads as its
 * Restrição's label ("até 2h"), as the Sessions list and Contar say it
 * (#272). */
const requestOf = (
  front: YamlMapping,
  people: ReadonlyArray<BillboardPerson>,
  minRating: number,
): BillboardRequest => {
  const context = front.get('context')
  const who = requestWho(people)
  const floor = `nota ${numberText(minRating)}+ no IMDb`
  const parts = requestLabelParts(front, floor)
  const rule = front.get('rule')
  const name = get(rule, 'name')
  if (name === 'average') parts.push('pela média')
  else if (name === 'by') {
    const slug = textOf(get(rule, 'person')) ?? ''
    parts.push(
      `pelo gosto de ${people.find((p) => p.slug === slug)?.name ?? slug}`,
    )
  }
  const speech = get(context, 'request')
  return {
    speech: textOf(speech),
    additions: additionsOf(front),
    who,
    parts,
    // `requestLabelParts` says the floor only when none was asked.
    ...(!mappings(get(context, 'constraints')).some(
      (item) => get(item, 'name') === 'min_rating',
    ) && { floor }),
    // On unless the version stored it off (#996).
    unseen: !mappings(get(context, 'constraints')).some((item) =>
      unseenOff(yamlToJson(item) as StoredConstraint),
    ),
    ...childMaxRatingOf(context),
  }
}

/** The rating that let the film into a Session with a child, from its
 * line in the body (#1094). */
const childRatingOfFilm = (film: FilmInBody): { childRating?: ChildRating } => {
  for (const line of film.filmLines) {
    const childRating = childRatingOf(line.text)
    if (childRating !== undefined) return { childRating }
  }
  return {}
}

/** What puts the film outside the request, when the Falta relaxed it in
 * (#1229). */
const outsideRequest = (
  shortfall: Shortfall | undefined,
  year: number | null,
  film: FilmInBody,
): { outsideRequest?: string } => {
  const outside = outsideRequestOf(shortfall, { year, lines: film.filmLines })
  return outside === undefined ? {} : { outsideRequest: outside }
}

/** The `child` Restrição's highest rating, when the version has it on. */
const childMaxRatingOf = (
  context: YamlValue | undefined,
): { childMaxRating?: string; childAge?: number } => {
  const child = mappings(get(context, 'constraints')).find(
    (item) => get(item, 'name') === 'child',
  )
  const max = textOf(get(child, 'max_age_rating'))
  if (max === null) return {}
  const age = yamlToJson(get(child, 'age') ?? null)
  return {
    childMaxRating: max,
    ...(typeof age === 'number' && { childAge: age }),
  }
}

/** The Session's earlier versions, oldest first (#1092). */
const earlierOf = (
  front: YamlMapping,
  people: ReadonlyArray<BillboardPerson>,
  owner: string | null,
): BillboardEarlier[] =>
  sessionVersions(front)
    .slice(0, -1)
    .map((version) => ({
      version: Number(yamlToJson(version.get('version') ?? null)),
      films: shownFilms(version).map((film) => film.id),
      dropped: droppedOf(version, people, owner),
    }))

/** What left the previous version, and why (`_saiu`). */
const droppedOf = (
  front: YamlMapping,
  people: ReadonlyArray<BillboardPerson>,
  owner: string | null,
): BillboardDropped[] => {
  const list = front.get('dropped')
  const name = (slug: string) =>
    slug === owner
      ? 'você'
      : (people.find((p) => p.slug === slug)?.name ?? slug)
  const out: BillboardDropped[] = []
  for (const item of mappings(list)) {
    // A file written by hand may lack a field: Python reads it with `.get`.
    const drop = yamlToJson(item) as unknown as Omit<
      BillboardDropped,
      'reason'
    > &
      Partial<{
        people: string[]
        person: string
        text: string
        constraint: string
        label: string
        unseen: UnseenBefore[]
      }>
    let reason: string
    if (drop.cause === 'seen') {
      const who = drop.people ?? []
      const names = [
        who.slice(0, -1).map(name).join(', '),
        who.length > 0 ? name(who.at(-1) ?? '') : '',
      ]
        .filter(Boolean)
        .join(' e ')
      reason = pyStrip(`${names} já ${who.length === 1 ? 'viu' : 'viram'}`)
    } else if (drop.cause === 'constraint' && drop.unseen?.length)
      // The Série na ordem: who did not see the film before (#165).
      reason = unseenText(drop.unseen, name)
    else if (drop.cause === 'constraint' || drop.cause === 'min_rating')
      reason = drop.label || drop.constraint || ''
    else if (drop.cause === 'veto') {
      const by =
        drop.person === owner
          ? 'seu Veto'
          : `Veto de ${name(drop.person ?? '')}`
      reason =
        drop.text === LEFT_TEXT
          ? drop.person === owner
            ? 'você largou'
            : `${name(drop.person ?? '')} largou`
          : `${by}: “${drop.text ?? ''}”`
    } else if (drop.cause === 'mood') reason = 'outro Clima'
    else reason = 'trocado'
    out.push({ ...drop, reason } as BillboardDropped)
  }
  return out
}

const isFact = (e: BodyEvidence) => e.kind !== 'guess'

/** A Já visto's line (`signals/lists.ts`). */
const isSeen = (e: BodyEvidence) => e.against && e.text === SEEN_PLURAL.one

/** A Feedback's Fonte as whoever looks reads it: the Dono who relayed it
 * is "você" (#277), and another Dono is named, for with two Donos "o Dono"
 * names no one (#1219). */
const RELAYED = /, repassado pelo Dono$/u

/** An import's Fonte named after its Pessoa: "Letterboxd de Bruno", "RSS
 * do Letterboxd de Bruno", "CSV notas.csv de Bruno". */
const IMPORT_SOURCE =
  /^(RSS do )?(Letterboxd|Trakt|Simkl|TV Time|IMDb|Netflix|CSV .+) d[eoa] (.+)$/u

/** Her own import's Fonte as she reads it (#1044, #1348): "seu
 * Letterboxd", "RSS do seu Letterboxd", "sua Netflix"; any other as it
 * is. */
const yourSource = (source: string, name: string | undefined): string => {
  const match = IMPORT_SOURCE.exec(source)
  if (match === null || name === undefined || match[3] !== name) return source
  const service = match[2] ?? ''
  return `${match[1] ?? ''}${service === 'Netflix' ? 'sua' : 'seu'} ${service}`
}

/** A Fonte of a Presente's Evidence as the Cartaz shows it. */
type Relaying = (person: string, source: string) => string

const relayKey = (person: string, source: string) => `${person}\u0000${source}`

/** Who relayed each relayed Feedback Fonte of the Cartaz's lines, by
 * Presente and Fonte: the Dono of the Session whose reaction it is. */
const relayersOf = (films: ReadonlyArray<FilmInBody>) =>
  Effect.gen(function* () {
    const pairs = new Map<string, { person: string; source: string }>()
    for (const film of films)
      for (const [person, evidence] of Object.entries(film.evidence))
        for (const e of evidence)
          if (e.source !== null && RELAYED.test(e.source))
            pairs.set(relayKey(person, e.source), { person, source: e.source })
    const out = new Map<string, string>()
    if (pairs.size === 0) return out
    const sessions = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const found = new Map<string, string>()
        const rows = yield* db.all(
          `SELECT r.pessoa,r.fonte,min(r.sessao) AS sessao
           FROM json_each(?) p JOIN reacoes r
             ON r.pessoa=json_extract(p.value,'$.person') AND r.fonte=json_extract(p.value,'$.source')
           WHERE r.repassada=1 GROUP BY r.pessoa,r.fonte`,
          JSON.stringify([...pairs.values()]),
        )
        for (const row of rows)
          found.set(
            relayKey(String(row['pessoa']), String(row['fonte'])),
            String(row['sessao']),
          )
        return found
      }),
    )
    const owners = new Map<string, string | null>()
    for (const [key, session] of sessions) {
      if (!owners.has(session)) {
        const { frontmatter } = yield* readSession(session).pipe(
          Effect.orElseSucceed(() => ({
            frontmatter: new Map() as YamlMapping,
          })),
        )
        owners.set(session, textOf(frontmatter.get('owner')))
      }
      const by = owners.get(session)
      if (by) out.set(key, by)
    }
    return out
  })

/** The plural of each singular wording of a Presente's own Evidence, as
 * the files that write it give it, for a line two or more Presentes share
 * (#351). */
const PLURAL: ReadonlyArray<PluralWording> = [
  ...SEED_PLURALS,
  OWN_SCALE_PLURAL,
  HIGH_RATINGS_PLURAL,
  SEEN_PLURAL,
  ...WATCHLIST_PLURALS,
]

/** A line as the names before it read: the engine writes each Presente's
 * Evidence in the singular, and "Você e Iara: deu 10 de 10 a X" would not
 * agree (#351). */
const agreeing = (text: string, people: number): string =>
  people > 1
    ? PLURAL.reduce(
        (out, { one, many, start }) =>
          !start
            ? out.replace(one, many)
            : out.startsWith(one)
              ? many + out.slice(one.length)
              : out,
        text,
      )
    : text

/** Her line through a Motivo: the strongest of hers that reads as it, a
 * Fato and not against the film; with `link`, one through that link
 * first. */
const motivoLine = (
  evidence: ReadonlyArray<BodyEvidence>,
  reason: FilmReason | null,
  link: ReasonLink | null = null,
): BodyEvidence | undefined => {
  if (reason === null) return undefined
  const through = evidence.filter((e) => {
    if (!isFact(e) || e.against) return false
    const read = readLine(e.text)
    return read !== null && sameReason(read, reason)
  })
  return (
    (link === null
      ? undefined
      : through.find((e) => readLink(e.text)?.link === link)) ?? through[0]
  )
}

/** The link a film's Motivo is shown through (#1220): a Declarado if any
 * Presente's line is one, else the first Presente's line's. */
const filmLink = (
  film: FilmInBody,
  reason: FilmReason | null,
): ReasonLink | null => {
  const links = Object.values(film.evidence).flatMap((evidence) => {
    const line = motivoLine(evidence, reason)
    return line === undefined ? [] : (readLink(line.text)?.link ?? [])
  })
  return links.find((l) => l === 'stated') ?? links[0] ?? null
}

/** A line with its Força, which picks and orders the lines and stays in the
 * engine (#3829). */
type RuledLine = BillboardLine & { readonly strength: Strength }

const lineKey = (line: RuledLine) =>
  JSON.stringify([line.people, line.strength, line.against, line.text])

/** The lines every film of a list of two or more has (#272): between two as
 * strong, a row shows the one that is its own. */
const sharedLines = (films: ReadonlyArray<Card>): ReadonlySet<string> => {
  const [first, ...rest] = films.map(({ lines }) => new Set(lines.map(lineKey)))
  if (first === undefined || rest.length === 0) return new Set()
  return new Set([...first].filter((key) => rest.every((l) => l.has(key))))
}

/** The place of the line a row shows (#2957). */
const rowLineOf = (
  lines: ReadonlyArray<RuledLine>,
  shared: ReadonlySet<string>,
): number => {
  const rank = (line: RuledLine) =>
    (line.against ? 10 : 0) +
    STRENGTH_ORDER[line.strength] * 2 +
    (shared.has(lineKey(line)) ? 1 : 0)
  const ranks = lines.map(rank)
  return ranks.indexOf(Math.min(...ranks))
}

const ungraded = (ruled: RuledLine): BillboardLine => {
  const { strength: _, ...line } = ruled
  return line
}

/** The cards as they leave the engine: each with its row's line, and no
 * Força but for an installed app. */
const shownCards = (
  cards: ReadonlyArray<Card>,
  sections: ReadonlyArray<BillboardSection>,
  installedApp: boolean,
): ReadonlyArray<ShownCard> => {
  const inList = sharedLines(cards)
  const inSection = new Map(
    sections.flatMap(({ films }) => {
      const shared = sharedLines(cards.filter(({ id }) => films.includes(id)))
      return films.map((id) => [id, shared] as const)
    }),
  )
  return cards.map(({ lines, ...card }) => ({
    ...card,
    lines: installedApp ? lines : lines.map(ungraded),
    ...(lines.length > 0 && {
      rowLine: {
        section: rowLineOf(lines, inSection.get(card.id) ?? new Set()),
        list: rowLineOf(lines, inList),
      },
    }),
  }))
}

/** The strongest Evidence of each Presente with a Fato, the ones with the
 * same sharing a line, the strongest lines first (`_linhas`). Under a
 * section, her line is the strongest that passes through its Motivo when
 * she has one (#1088), through the link the others' lines show when she
 * has that (#1220), and the lines through the Motivo come first, right
 * under the title that names it. A genre is said in the screen words. */
const linesOf = (
  film: FilmInBody,
  relaying: Relaying,
  reason: FilmReason | null = null,
  words?: ReadonlyMap<string, string>,
): RuledLine[] => {
  const groups = new Map<
    string,
    {
      evidence: BodyEvidence
      details: ReadonlyArray<LinkDetail> | undefined
      people: string[]
      motivo: boolean
    }
  >()
  const link = filmLink(film, reason)
  for (const [person, evidence] of Object.entries(film.evidence)) {
    // What weighs against the film still comes first ("pesa contra").
    const fact = evidence.find(isFact)
    const motivo =
      fact?.against === true ? undefined : motivoLine(evidence, reason, link)
    const strongest = motivo ?? fact
    if (strongest === undefined) continue
    // Her other lines through the same elo join it (#1535).
    const elo = linkGroupOf(strongest, evidence)
    const shown: BodyEvidence =
      elo === null
        ? strongest
        : { ...strongest, text: elo.text, strength: elo.strength }
    const key = JSON.stringify([
      shown.text,
      elo === null ? shown.source : elo.details,
      shown.date,
      shown.strength,
      shown.kind,
      shown.against,
    ])
    const group = groups.get(key)
    if (group) group.people.push(person)
    else
      groups.set(key, {
        evidence: shown,
        details: elo?.details,
        people: [person],
        motivo: motivo !== undefined,
      })
  }
  return [...groups.values()]
    .map((g, index) => ({ g, index }))
    .sort(
      (a, b) =>
        Number(b.g.motivo) - Number(a.g.motivo) ||
        STRENGTH_ORDER[a.g.evidence.strength] -
          STRENGTH_ORDER[b.g.evidence.strength] ||
        a.index - b.index,
    )
    .map(({ g }) => ({
      people: g.people,
      strength: g.evidence.strength as Strength,
      text: saidInWords(agreeing(g.evidence.text, g.people.length), words),
      source:
        g.details === undefined && g.evidence.source
          ? relaying(g.people[0] ?? '', g.evidence.source)
          : null,
      against: g.evidence.against,
      ...(g.details !== undefined && {
        details: g.details.map((d) => ({
          ...d,
          text: saidInWords(d.text, words),
          source: d.source ? relaying(g.people[0] ?? '', d.source) : null,
        })),
      }),
    }))
}

const readsAs = (line: BodyEvidence, motivo: FilmReason): boolean => {
  const read = readLine(line.text)
  return read !== null && sameReason(read, motivo)
}

/** A Presente's reasons before the titles in their pictures have names. */
type ReadReasons = Omit<BillboardReasons, 'reasons'> & {
  readonly reasons: ReadonlyArray<
    Omit<BillboardReason, 'picture'> & Pick<BodyReason, 'picture'>
  >
}

/** Each Presente's reasons on the film, each made from her own block of the
 * body alone (#3826). */
const reasonsFor = (
  reasons: NonNullable<FilmInBody['reasons']>,
  {
    owner,
    relaying,
    motivo,
    words,
  }: {
    /** Whoever looks, whom the sentence speaks to. */
    readonly owner: string | null
    readonly relaying: Relaying
    readonly motivo: FilmReason | null
    readonly words?: ReadonlyMap<string, string>
  },
): ReadReasons[] =>
  Object.entries(reasons).flatMap(([person, hers]) => {
    if (hers.length === 0) return []
    const say = (text: string) =>
      (person === owner ? toHer : toOthers)(saidInWords(text, words))
    const first = ({ against, evidence }: BodyReason) =>
      motivo !== null &&
      !against &&
      evidence.some((line) => readsAs(line, motivo))
    return [
      {
        person,
        reasons: [...hers]
          .sort((a, b) => Number(first(b)) - Number(first(a)))
          .map(({ text, against, weight, evidence, picture }) => ({
            text: say(text),
            against,
            weight,
            picture,
            ...reasonOrigin(
              evidence.map((line) => ({
                text: line.text,
                source: line.source && relaying(person, line.source),
              })),
              say,
            ),
          })),
      },
    ]
  })

/** The film with only the Evidência behind the reasons for it, which is all
 * a section's title may speak of (#3826); as it is in a Session from before
 * the reasons. */
const behindReasons = (film: FilmInBody): FilmInBody =>
  film.reasons === undefined
    ? film
    : {
        ...film,
        evidence: Object.fromEntries(
          Object.entries(film.reasons).map(([person, reasons]) => [
            person,
            reasons
              .filter((reason) => !reason.against)
              .flatMap((reason) => reason.evidence)
              .filter((line) => !line.against),
          ]),
        ),
      }

const REASON_KINDS: ReadonlyArray<ReasonKind> = ['entity', 'film', 'taste']

/** The Motivo the file kept for a film, or null (none, or not readable). */
const storedReason = (value: YamlValue | undefined): FilmReason | null => {
  if (!isMapping(value)) return null
  const kind = textOf(value.get('kind'))
  const reason = REASON_KINDS.find((k) => k === kind)
  if (reason === undefined) return null
  const name = textOf(value.get('name'))
  return {
    kind: reason,
    ...(name !== null && { name }),
    people: texts(value.get('people')),
  }
}

/** An entity section's title (#1088, #1220). "Porque você gosta de X"
 * names who likes it through a Declarado or a strong link; with nobody,
 * the link every line under it shows ("Com Stephen Root, de Corra!"), and
 * "Ligados a X" when they show different links. */
const entityTitle = (
  name: string,
  who: ReadonlyArray<BillboardPerson>,
  link: EntityLink,
): string => {
  if (who.length > 0) {
    const label = link.only === 'genre' ? lowerLabel(name) : name
    const names = listText(who.map((p) => (p.owner ? 'você' : p.name)))
    return `Porque ${names} ${who.length > 1 ? 'gostam' : 'gosta'} de ${label}`
  }
  const neutral = link.only === null ? undefined : NEUTRAL[link.only]
  if (neutral === undefined) return `Ligados a ${name}`
  return link.seed === undefined
    ? neutral(name)
    : `${neutral(name)}, de ${withoutYear(link.seed)}`
}

/** A section's title, naming who has its Motivo. With nobody whose seed
 * is a liked Nota (#272), it names the link alone. */
const sectionTitle = (
  kind: BillboardSection['kind'],
  name: string,
  who: ReadonlyArray<BillboardPerson>,
  link: EntityLink,
): string => {
  const names = listText(who.map((p) => (p.owner ? 'você' : p.name)))
  const many = who.length > 1
  switch (kind) {
    case 'bet':
      return 'Aposta'
    case 'other':
      return 'Outras escolhas'
    case 'entity':
      return entityTitle(name, who, link)
    case 'film':
      return who.length === 0
        ? `Parecidos com ${name}`
        : `Porque ${names} ${many ? 'gostaram' : 'gostou'} de ${name}`
    case 'taste':
      return `Gente de gosto parecido com ${names} gostou`
  }
}

/** The line each Presente has through a film's Motivo, by slug, and
 * whether it is the one `linesOf` puts on the card: not for her whose
 * strongest Fato weighs against the film (her "pesa contra" shows
 * instead, #1348). */
const shownLines = (
  film: FilmInBody | undefined,
  reason: FilmReason,
): ReadonlyArray<readonly [string, BodyEvidence, boolean]> => {
  if (film === undefined) return []
  const link = filmLink(film, reason)
  return Object.entries(film.evidence).flatMap(([person, evidence]) => {
    const line = motivoLine(evidence, reason, link)
    const shown = evidence.find(isFact)?.against !== true
    return line === undefined ? [] : [[person, line, shown] as const]
  })
}

/** Who of a film's Motivo has a line that reads as it, shown or not. */
const readingAs = (
  film: FilmInBody | undefined,
  reason: FilmReason,
): ReadonlyArray<string> =>
  film === undefined
    ? []
    : Object.entries(film.evidence).flatMap(([person, evidence]) =>
        evidence.some((line) => {
          const read = readLine(line.text)
          return read !== null && sameReason(read, reason)
        })
          ? [person]
          : [],
      )

/** Who of a film's Motivo the title may say liked it (#272): the taste
 * neighbours' Motivo is everyone's; another leaves out who has lines for
 * it and none liked (Iara's "deu 6 de 10 a O Farol de Areia"). With no
 * line that reads as it (a file edited by hand), she stays. */
const likedBy = (
  film: FilmInBody | undefined,
  reason: FilmReason,
): ReadonlyArray<string> => {
  if (reason.kind === 'taste' || film === undefined) return reason.people
  return reason.people.filter((person) => {
    const lines = (film.evidence[person] ?? []).filter((line) => {
      const read = readLine(line.text)
      return read !== null && sameReason(read, reason)
    })
    return lines.length === 0 || lines.some(likedLine)
  })
}

/** A run of neighbours with the same Motivo, while `sectionsOf` reads it. */
type SectionRun = {
  key: string
  kind: BillboardSection['kind']
  name: string
  who: Set<string>
  reads: Set<string>
  shown: Array<readonly [string, BodyEvidence, boolean]>
  films: string[]
}

const newRun = (
  key: string,
  kind: SectionRun['kind'],
  name: string,
): SectionRun => ({
  key,
  kind,
  name,
  who: new Set<string>(),
  reads: new Set<string>(),
  shown: [],
  films: [],
})

/** Who a run's title names: only through the lines her cards show
 * (#1348); none, or only weak Notas below 8, and the title says the link
 * alone. */
const runWho = (
  run: SectionRun,
  people: ReadonlyArray<BillboardPerson>,
): BillboardPerson[] =>
  people.filter((p) => {
    if (!run.who.has(p.slug)) return false
    if (run.kind === 'taste') return true
    const own = run.shown.flatMap(([person, line, shown]) =>
      person === p.slug && shown ? [line] : [],
    )
    if (own.length === 0) return !run.reads.has(p.slug)
    return run.kind === 'entity' ? likesThrough(own) : own.some(likedLine)
  })

/** The films in sections: a run of neighbours with the same Motivo is one;
 * the Aposta is always its own. Its title follows the lines its films
 * show through the Motivo (#1220), a genre in the screen words. */
const sectionsOf = (
  films: ReadonlyArray<Pick<BillboardFilm, 'id' | 'bet'>>,
  reasons: ReadonlyMap<string, FilmReason | null>,
  people: ReadonlyArray<BillboardPerson>,
  bodies: ReadonlyArray<FilmInBody>,
  words: GenreWords = new Map(),
): BillboardSection[] => {
  const body = new Map(bodies.map((f) => [f.id, f]))
  const runs: SectionRun[] = []
  for (const film of films) {
    const reason = film.bet ? null : (reasons.get(film.id) ?? null)
    const kind: SectionRun['kind'] = film.bet
      ? 'bet'
      : (reason?.kind ?? 'other')
    const said = reason?.name ?? ''
    const key = JSON.stringify([kind, said])
    const last = runs.at(-1)
    const run =
      last !== undefined && last.key === key && kind !== 'bet'
        ? last
        : newRun(key, kind, words.get(film.id)?.get(said) ?? said)
    if (run !== last) runs.push(run)
    run.films.push(film.id)
    if (reason === null) continue
    const shown = body.get(film.id)
    for (const slug of likedBy(shown, reason)) run.who.add(slug)
    for (const slug of readingAs(shown, reason)) run.reads.add(slug)
    run.shown.push(...shownLines(shown, reason))
  }
  return runs.map((run, i) => ({
    kind: run.kind,
    title: sectionTitle(
      run.kind,
      run.name,
      runWho(run, people),
      runLink(run.shown.map(([, line]) => line)),
    ),
    again: runs.slice(0, i).some((r) => r.key === run.key),
    films: run.films,
  }))
}

/** The saved "indicado por Teo" (#506) as whoever looks reads it: her own
 * Indicação says "indicado por você" (#935). A card with no saved line,
 * or whose nominators do not include her, stays as saved. */
const yoursNominated = (
  card: Card,
  who: ReadonlyArray<string> | undefined,
  names: ReadonlyMap<string, string>,
  owner: string | null,
): Card =>
  card.nomination === undefined ||
  who === undefined ||
  owner === null ||
  !who.includes(owner)
    ? card
    : {
        ...card,
        nomination: `indicado por ${listText(who.map((p) => (p === owner ? 'você' : (names.get(p) ?? p))))}`,
      }

/** Tonight's film (#398) with its Motivo, the title of its section among
 * `sections`. */
const tonightCard = (
  tonight: Tonight | null,
  cards: ReadonlyArray<
    Pick<BillboardFilm, 'id' | 'title' | 'secondTitle' | 'watchProviders'>
  >,
  sections: ReadonlyArray<BillboardSection>,
): BillboardTonight | null => {
  if (tonight === null) return null
  const section = sections.find((s) => s.films.includes(tonight.film))
  const card = cards.find((c) => c.id === tonight.film)
  return {
    film: tonight.film,
    ...shownNames(card ?? tonight),
    reason:
      section === undefined || section.kind === 'other' ? null : section.title,
    confirmed: tonight.confirmed,
    waiting: tonight.waiting,
    allYes: tonight.allYes,
    ...(tonight.match && { match: true as const }),
    ...(card?.watchProviders !== undefined && {
      watchProviders: card.watchProviders,
    }),
  }
}

const onlyShown = (
  id: string,
  films: ReadonlyArray<FilmInBody>,
  shown: ReadonlyArray<string>,
): Effect.Effect<FilmInBody[], EngineError> =>
  Effect.gen(function* () {
    if (shown.length === 0)
      return yield* engineError(
        'invalid_usage',
        '--filmes vazio: passe os IDs do IMDb dos filmes mostrados',
      )
    if (new Set(shown).size !== shown.length)
      return yield* engineError('invalid_usage', '--filmes repete um filme')
    const byId = new Map(films.map((f) => [f.id, f]))
    const outside = shown.filter((f) => !byId.has(f))
    if (outside.length > 0)
      return yield* engineError(
        'invalid_usage',
        `${outside.join(', ')} fora da Recomendação da Sessão ${id}`,
      )
    return shown.map((f, i) => ({
      ...(byId.get(f) as FilmInBody),
      position: i + 1,
    }))
  })

/** The film with only `people`'s Evidence and reasons. */
const visibleTo = (
  film: FilmInBody,
  people: ReadonlyArray<string>,
): FilmInBody => {
  const theirs = <A>(by: Readonly<Record<string, A>>) =>
    Object.fromEntries(
      Object.entries(by).filter(([person]) => people.includes(person)),
    )
  return {
    ...film,
    evidence: theirs(film.evidence),
    ...(film.reasons !== undefined && { reasons: theirs(film.reasons) }),
  }
}

/** A card before its Ficha técnica and the pictures of its reasons, which are
 * read after the cards. */
type ShownCard = Omit<BillboardFilm, 'details' | 'reasons'> & {
  readonly reasons?: ReadonlyArray<ReadReasons>
}
type Card = Omit<ShownCard, 'lines' | 'rowLine'> & {
  readonly lines: ReadonlyArray<RuledLine>
}
type ChosenBlock = Omit<BillboardChosen, 'details'>
type ModelWithoutDetails = Omit<Billboard, 'films' | 'chosen'> & {
  readonly films: ReadonlyArray<ShownCard>
  readonly chosen?: ChosenBlock
}

/** The Ficha técnica of each card and of the chosen film's block (#572), and
 * the pictures of the reasons (#4527): catalog facts and TMDB's extras, read
 * now, never saved. */
const withDetails = (model: ModelWithoutDetails) =>
  Effect.gen(function* () {
    const { chosen, ...rest } = model
    const ids = [
      ...model.films.map((film) => film.id),
      ...(chosen === undefined ? [] : [chosen.id]),
    ]
    const fichas = yield* filmDetails({ films: ids })
    const ficha = (i: number) => fichas[i] as FilmDetails
    const drawn = yield* reasonPictures(
      model.films.flatMap(({ reasons = [] }) =>
        reasons.flatMap((theirs) => theirs.reasons.map((r) => r.picture)),
      ),
    )
    const films = model.films.map(({ reasons, ...film }, i) => ({
      ...film,
      ...(reasons !== undefined && {
        reasons: reasons.map((theirs) => ({
          ...theirs,
          reasons: theirs.reasons.map((reason) => ({
            ...reason,
            picture: drawn(reason.picture),
          })),
        })),
      }),
      details: ficha(i),
    }))
    return {
      ...rest,
      films,
      ...(chosen !== undefined && {
        chosen: { ...chosen, details: ficha(films.length) },
      }),
    } satisfies Billboard
  })

function recordedLines(recorded: YamlMapping | undefined) {
  const labels = (key: string) =>
    listOf(recorded?.get(key)).filter((label) => typeof label === 'string')
  const awards = labels('awards')
  const curatedLists = labels('curated_lists')
  const critics = labels('critics')
  const nomination = recorded?.get('nomination')
  const householdList = recorded?.get('household_list')
  const collection = recorded?.get('collection')
  return {
    ...(awards.length > 0 && { awards }),
    ...(curatedLists.length > 0 && { curatedLists }),
    ...(critics.length > 0 && { critics }),
    ...(typeof nomination === 'string' && { nomination }),
    ...(typeof householdList === 'string' && { householdList }),
    ...(typeof collection === 'string' && { collection }),
  }
}

/** One film's card on the Cartaz; a film outside the Catálogo is
 * `invalid_data`. */
const filmCard = (
  db: Connection,
  input: {
    readonly id: string
    readonly seasons: ReadonlyMap<string, number>
    readonly catalog: Effect.Success<ReturnType<typeof catalogFilms>>
    readonly genres: Effect.Success<ReturnType<typeof headerGenres>>
    readonly film: FilmInBody
    readonly listed: ReadonlyMap<string, YamlMapping>
    /** The Presentes whose Nota prevista and coverage it shows. */
    readonly attendees: ReadonlyArray<string>
    /** The Feedback's chosen film and reactions, when it has them. */
    readonly feedback: Told | null
    /** Whoever looks. */
    readonly owner: string | null
    /** A relayed Fonte with who relayed it (#277, #1219). */
    readonly relaying: Relaying
    /** The version's Falta, which marks the films it relaxed in (#1229). */
    readonly shortfall: Shortfall | undefined
    /** The film's genres in the screen words (#1220). */
    readonly words?: ReadonlyMap<string, string>
  },
) =>
  Effect.gen(function* () {
    const { id, film, listed, attendees, feedback } = input
    const row = input.catalog.get(film.id)
    if (row === undefined)
      return yield* engineError(
        'invalid_data',
        `Sessão ${id}: ${film.id} não está no Catálogo`,
      )
    const header = yield* filmHeader(db, row, input.genres)
    const tmdb = yield* Tmdb
    const trailer = yield* tmdb.trailer(film.id)
    const synopsis = yield* tmdb.synopsis(film.id)
    const watchProviders = yield* tmdb.watchProviders(film.id)
    const recorded = listed.get(film.id)
    const motivo = storedReason(recorded?.get('reason'))
    const withoutFact = Object.entries(film.evidence)
      .filter(([, evidence]) => !evidence.some(isFact))
      .map(([person]) => person)
    const seen = Object.entries(film.evidence)
      .filter(([, evidence]) => evidence.some(isSeen))
      .map(([person]) => person)
    const isShow = row.kind === 'show'
    const chips = [
      ...(row.year ? [String(row.year)] : []),
      ...(row.runtimeMinutes && !isShow
        ? [sessionDuration(row.runtimeMinutes)]
        : []),
      ...header.genres,
    ]
    const card: Card = {
      position: film.position,
      id: film.id,
      ...shownNames(header),
      originalTitle: header.originalTitle,
      ...animeOf(header),
      new: pyTruthy(recorded?.get('new') ?? false),
      bet: pyTruthy(recorded?.get('bet') ?? false),
      ...(isCautiousBet(recorded) && {
        cautiousBet: true as const,
        cautiousBetReason: CAUTIOUS_BET_REASON,
      }),
      poster: header.poster ? header.poster.replace('/w185/', '/w500/') : null,
      imdbUrl: header.imdbUrl,
      ...(trailer !== null && { trailer }),
      ...(watchProviders !== null && { watchProviders }),
      imdbRating: header.imdbRating,
      imdbRatingText:
        header.imdbRating === null ? null : imdbRatingLabel(header.imdbRating),
      votesText: votesText(header.imdbVotes),
      chips,
      ...(isShow && {
        show: showLine(
          input.seasons.get(row.id) ?? 0,
          row.runtimeMinutes,
          row.anime,
        ),
      }),
      ...recordedLines(recorded),
      ...childRatingOfFilm(film),
      ...outsideRequest(input.shortfall, row.year, film),
      synopsis: firstSentence(synopsis?.text ?? null),
      ...(synopsis?.language === 'en' && { synopsisLanguage: 'en' as const }),
      ...(film.reasons !== undefined && {
        reasons: reasonsFor(film.reasons, {
          owner: input.owner,
          relaying: input.relaying,
          motivo,
          words: input.words,
        }),
      }),
      lines: linesOf(film, input.relaying, motivo, input.words),
      withoutFact,
      seen,
      coverage: coverageText(
        attendees.length - withoutFact.length,
        attendees.length,
      ),
      predictedRatings: predictionsOf(
        recorded,
        attendees,
        (yield* Environment).weights.prediction_confidence,
      ),
    }
    if (feedback?.chosen !== film.id) return card
    return {
      ...card,
      reactions: reactionsOf(card.predictedRatings, feedback, attendees),
    }
  })

/** The chosen film when no card shows it, with the Nota prevista the
 * version stored when it was in the Recomendação; `null` when the Catálogo
 * no longer has it. */
const chosenWithoutCard = (
  db: Connection,
  feedback: Told,
  listed: ReadonlyMap<string, YamlMapping>,
  attendees: ReadonlyArray<string>,
): Effect.Effect<ChosenBlock | null, EngineError | SqliteError, Tmdb | Run> =>
  Effect.gen(function* () {
    const row = yield* catalogFilm(db, feedback.chosen)
    if (row === undefined) return null
    const header = yield* filmHeader(db, row)
    return {
      id: feedback.chosen,
      ...shownNames(header),
      year: row.year,
      reactions: reactionsOf(
        predictionsOf(listed.get(feedback.chosen), attendees),
        feedback,
        attendees,
      ),
    }
  })

/** The stars and comments of every reply of every version, by film
 * (#272): the versions in order, then the current one. */
const notesOf = (front: YamlMapping): Map<string, BillboardNotes> => {
  const replies = [
    ...listOf(front.get('versions')).flatMap((version) =>
      isMapping(version) ? listOf(version.get('replies')) : [],
    ),
    ...listOf(front.get('replies')),
  ]
  const notes = new Map<string, { stars: number | null; comments: string[] }>()
  for (const reply of replies) {
    if (!isMapping(reply)) continue
    for (const film of mappings(reply.get('films'))) {
      const id = pyStrValue(film.get('id') ?? null)
      const note = notes.get(id) ?? { stars: null, comments: [] }
      const stars = yamlToJson(film.get('stars') ?? null)
      if (typeof stars === 'number') note.stars = stars
      const comment = textOf(film.get('comment'))
      if (comment && !note.comments.includes(comment))
        note.comments.push(comment)
      notes.set(id, note)
    }
  }
  return notes
}

/** A Fonte as whoever looks reads it: her own import as hers, and who
 * relayed the reaction by name, "você" for her (#1219). */
const relayingFor =
  (
    owner: string | null,
    relayedByYou: boolean,
    relayers: ReadonlyMap<string, string>,
    names: ReadonlyMap<string, string>,
  ): Relaying =>
  (person, source) => {
    if (person === owner) {
      const own = yourSource(source, names.get(person))
      if (own !== source) return own
    }
    const by =
      relayers.get(relayKey(person, source)) ?? (relayedByYou ? owner : null)
    if (by === null || !RELAYED.test(source)) return source
    if (by === owner) return source.replace(RELAYED, ', repassado por você')
    const name = names.get(by)
    return name === undefined
      ? source
      : source.replace(RELAYED, `, repassado por ${name}`)
  }

/** A counted Session's Feedback as the Cartaz shows it; none while open. */
const feedbackOf = (id: string, front: YamlMapping) => {
  const chosen = front.get('chosen')
  if (isOpen(front) || !pyTruthy(chosen ?? null)) return null
  return {
    chosen: pyStrValue(chosen ?? null),
    given: readableReactions(id, front),
    comments: feedbackComments(front),
  }
}

function requestDetails(
  front: YamlMapping,
  people: ReturnType<typeof billboardPeople>,
  owner: string | null,
  minimumRating: number,
  shortfall: ReturnType<typeof storedShortfall>,
) {
  return {
    request: requestOf(front, people, minimumRating),
    dropped: droppedOf(front, people, owner),
    ...(isOpen(front) &&
      sessionVersions(front).length > 1 && {
        earlier: earlierOf(front, people, owner),
      }),
    ...(shortfall !== undefined && {
      shortfall: shortfallText(
        shortfall,
        storedKind(front.get('context')) === 'show' ? 'show' : 'film',
      ),
    }),
    ...warningsOf(front),
  }
}

/** The Cartaz of a Session (`cartaz.gerar`), as data. Reads only. */
export const billboardModel = (
  input: BillboardRequestInput,
): Effect.Effect<Billboard, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    const id = input.session
    const { frontmatter: front, body } = yield* readSession(id)
    const attendees = texts(front.get('attendees'))
    let films: ReadonlyArray<FilmInBody> = filmsInBody(attendees, body)
    if (input.shown !== undefined)
      films = yield* onlyShown(id, films, input.shown)
    const viewers = input.viewers
    const visible =
      viewers === undefined
        ? attendees
        : attendees.filter((slug) => viewers.includes(slug))
    const { weights } = yield* Environment
    // "Você" is whoever looks: the logged-in Pessoa, else the Session's Dono.
    const sessionOwner = textOf(front.get('owner'))
    const owner = (yield* Owner) ?? sessionOwner
    const relayedByYou = owner !== null && owner === sessionOwner
    const relayers = yield* relayersOf(films)
    const listed = new Map<string, YamlMapping>()
    for (const item of mappings(front.get('recommendation')))
      listed.set(pyStrValue(item.get('id') ?? null), item)
    const withReasons = [...listed.values()].some((item) => item.has('reason'))
    const reasons = new Map(
      [...listed].map(([filmId, item]) => [
        filmId,
        storedReason(item.get('reason')),
      ]),
    )
    const feedback = feedbackOf(id, front)
    const model = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const names = new Map(
          (yield* db.all('SELECT slug, nome FROM pessoas')).map((row) => [
            String(row['slug']),
            String(row['nome']),
          ]),
        )
        const people = billboardPeople(attendees, names, owner)
        const relaying = relayingFor(owner, relayedByYou, relayers, names)
        const notes = notesOf(front)
        const nominators = nominatedBy(storedNominations(front))
        const shortfall = storedShortfall(
          yamlToJson(front.get('shortfall') ?? null),
        )
        const ids = films.map((f) => f.id)
        const words = yield* genreWords(db, ids)
        const catalog = yield* catalogFilms(db, ids)
        const genres = yield* headerGenres(db, ids)
        const seasons = yield* seasonsByShow(
          db,
          ids.filter((id) => catalog.get(id)?.kind === 'show'),
        )
        const cards: Card[] = []
        for (const film of films) {
          const made = yield* filmCard(db, {
            seasons,
            catalog,
            genres,
            id,
            film: viewers === undefined ? film : visibleTo(film, visible),
            listed,
            attendees: visible,
            feedback,
            owner,
            relaying,
            shortfall,
            words: words.get(film.id),
          })
          const card = yoursNominated(
            made,
            nominators.get(film.id),
            names,
            owner,
          )
          const note = notes.get(film.id)
          cards.push(note === undefined ? card : { ...card, notes: note })
        }
        const removed = isOpen(front) ? yield* removedStrip(db, front) : []
        const chosenBlock =
          feedback === null || cards.some((c) => c.id === feedback.chosen)
            ? null
            : yield* chosenWithoutCard(db, feedback, listed, attendees)
        const behind = films.map(behindReasons)
        const sections = withReasons
          ? sectionsOf(cards, reasons, people, behind, words)
          : []
        // Tonight's Motivo names only whoever looks, as her sheets do.
        const evening = tonightOf(front)
        const tonight = tonightCard(
          evening && cards.every((card) => card.id !== evening.film)
            ? (yield* withNames(db, [evening], ({ film }) => film))[0]!
            : evening,
          cards,
          withReasons
            ? sectionsOf(
                cards,
                reasons,
                people.filter((p) => visible.includes(p.slug)),
                behind,
                words,
              )
            : [],
        )
        const details = requestDetails(
          front,
          people,
          owner,
          weights.catalog.min_imdb_rating,
          shortfall,
        )
        return {
          session: id,
          version: Number(
            yamlToJson(currentVersion(front).get('version') ?? null),
          ),
          title: `Recomendação de ${pyStrValue(front.get('date') ?? null)}`,
          attendees: people,
          ...details,
          dropped: yield* withNames(db, details.dropped, (film) => film.id),
          ...(removed.length > 0 && { removed }),
          films: shownCards(cards, sections, input.installedApp ?? false),
          sections,
          moods: texts(get(front.get('context'), 'moods')),
          moodChoices: (yield* readMoods).map((m) => m.name),
          panel: storedPanel(front.get('context')),
          panelSliders: yield* panelSliders,
          open: isOpen(front),
          ...(chosenBlock !== null && { chosen: chosenBlock }),
          ...(tonight !== null && { tonight }),
          ...(storedKind(front.get('context')) === 'show' && {
            kind: 'show' as const,
          }),
          ...(mappings(get(front.get('context'), 'constraints')).some(
            (item) => get(item, 'name') === 'anime',
          ) && { anime: true as const }),
          ...(typeof front.get('household') === 'string' && {
            household: front.get('household') as string,
          }),
          ...(asksRequest(front) && {
            askRequest: { presets: (yield* presets()).map((p) => p.name) },
          }),
        }
      }),
    )
    return yield* withDetails(model)
  })

/** Records in `shown` the films the Dono saw, in screen order
 * (`sessao.mostrar`). A Session with Feedback stays as it is: the chosen
 * film's position was already recorded. No database row changes. */
export const showFilms = (
  id: string,
  shown: ReadonlyArray<string>,
): Effect.Effect<
  void,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const writer = yield* DataStore
    const author = yield* authorFor(yield* sessionOwner(id))
    yield* writer.transaction({ author, message: `show billboard ${id}` }, () =>
      Effect.gen(function* () {
        const { frontmatter, body } = yield* readSession(id)
        if (!isOpen(frontmatter)) return
        const titles = new Map<string, YamlValue>()
        const recommendation = frontmatter.get('recommendation')
        for (const item of mappings(recommendation))
          titles.set(
            pyStrValue(item.get('id') ?? null),
            item.get('title') ?? null,
          )
        const front = new Map(frontmatter)
        front.set(
          'shown',
          shown.map(
            (film, i) =>
              new Map<string, YamlValue>([
                ['position', pyInt(i + 1)],
                ['id', film],
                ['title', titles.get(film) ?? null],
              ]),
          ),
        )
        yield* writeSession(id, front, body)
      }),
    )
  })

/** `cartaz`: the Cartaz of a Session and, with `shown`, records them as
 * the films the Dono saw. The warnings are the sources' (a missing TMDB
 * key). */
export const billboard = (
  input: BillboardRequestInput,
): Effect.Effect<
  BillboardResult,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const run = yield* Run
    const before = (yield* run.warnings).length
    const model = yield* billboardModel(input)
    if (input.shown !== undefined) yield* showFilms(input.session, input.shown)
    return {
      session: input.session,
      films: model.films.length,
      warnings: (yield* run.warnings).slice(before),
      billboard: model,
    }
  })
