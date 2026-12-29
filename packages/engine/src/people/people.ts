import {
  titleKindOf,
  titleKindSql,
  type TitleKindMark,
} from '../catalog/title-kind.ts'
import { Effect, Schema } from 'effect'
import {
  isDeletedSlug,
  namesSlug,
  existingUsers,
  accessOf,
  accountById,
  accountByPerson,
  grantRole,
  readAccounts,
  writeAccounts,
  keptBeforeSignUp,
  DataStore,
  ENGINE_AUTHOR,
} from '../data/DataStore.ts'
import {
  isSequence,
  type YamlMapping,
  isMapping,
  pyReprValue,
  pyStrValue,
  type YamlValue,
  parseMarkdown,
  readMarkdown,
  writeMarkdown,
  isPyInt,
  pyIterate,
  pyTruthy,
  yamlToJson,
} from '../data/yaml.ts'
import { connectionCache } from '../sqlite/pool.ts'
import {
  AccountAccess,
  accountBehind,
  type Access,
  Owner,
  requestToday,
  type Run,
} from '../runtime/Run.ts'
import {
  Environment,
  type EngineError,
  engineError,
  type Weights,
} from '../runtime/EngineError.ts'
import {
  factId,
  isIsoDate,
  pyFloat,
  pyInt,
  casefold,
  personSlug,
  pyStrip,
} from '../compat/text.ts'
import {
  type Connection,
  type Row,
  type SqliteError,
  Sqlite,
} from '../sqlite/Sqlite.ts'
import { keptIds, type OtherReleases } from '../catalog/shown-entry.ts'

import {
  type Person,
  LEVELS,
  LINKS,
  sameQuestion,
  SETUP_STEPS,
  type SetupStep,
  SKIPS_TO_DROP,
  CHILD_AGE_MAX,
  childAgeOn,
  type Adjustment,
  type OpenQuestion,
  type Profile,
  type Veto,
} from './Person.ts'
import { basename, isAbsolute, relative, sep } from 'node:path'
import {
  checkSettings,
  defaultValues,
  encodeSettings,
  foldAdjustments,
  isEmpty,
  type ChoiceSettings,
} from '../recommendation/choice-settings.ts'
import {
  decodeTraktEdits,
  encodeTraktEdits,
  type TraktEdit,
} from './trakt-edits.ts'
import {
  checkPlaybackProfile,
  savedLook,
  pairSaysAll,
  sameValue,
  DEFAULT_AUDIO_PROFILE,
  type PlaybackProfile,
} from './audio-profile.ts'
import type { WrittenBy } from './actions.ts'
import { secondOf, type SecondTitle, titlesSql } from '../catalog/title.ts'
import {
  checkTitleNames,
  isDefaultNames,
  type TitleNames,
} from '../catalog/title-names.ts'

// What a Conta sees (#516, map #458, ADR 0010): the Pessoas it has Acesso to (`self` or `keeper`), and a Session
// whose Dono it has Acesso to, or one of whose Presentes it is. Anything else answers as if it were not there
// (`unknown_person`, `unknown_session`), so an account never learns that a slug or a Session id is taken. A Pessoa
// a Conta creates is kept by it; a guest of the Session link, by the Session Dono's Conta.

/** Who the edge says the request is. */
interface RequestWho {
  /** The Conta's id; `null` sees everything (the Session link). */
  readonly account?: string | null
  /** The logged-in Pessoa: her own Conta, when no `account` is given. */
  readonly owner?: string | null
  /** The profile someone else opened, which says it all. */
  readonly borrowed?: string
  readonly openedBy?: string
}

const accessCache = connectionCache<Access>()

/** The Acesso of a profile someone else opened: her Conta's, and only
 * herself when she has none. Never `null`, which sees everything. */
const borrowedAccess = Effect.fnUntraced(function* (
  person: string,
  { account, owner, openedBy }: RequestWho,
) {
  if (
    person === '' ||
    account !== undefined ||
    (owner !== undefined && owner !== person)
  )
    return yield* engineError(
      'invalid_usage',
      'o perfil aberto por outra Pessoa não roda em nome de mais ninguém',
      'borrowed_profile',
    )
  const own = yield* accessFor({ owner: person })
  return {
    ...(own ?? { account: '', self: person, people: new Set([person]) }),
    borrowed: true,
    ...(openedBy && { openedBy }),
  } satisfies Access
})

/** The request's Acesso, read once per run: `null` (sees everything) with
 * no Conta, and before users.sqlite exists (no Conta yet). */
export const accessFor = (
  who: RequestWho,
): Effect.Effect<Access | null, EngineError, Environment> =>
  Effect.gen(function* () {
    if (who.borrowed !== undefined)
      return yield* borrowedAccess(who.borrowed, who)
    const { account: id, owner = null } = who
    if (id === null || (id === undefined && owner === null)) return null
    // A Conta the edge names but users.sqlite lacks sees nothing.
    const none: Access | null =
      id === undefined ? null : { account: id, self: '', people: new Set() }
    if (!(yield* existingUsers)) return none
    return yield* readAccounts((db): Access | null => {
      const { cache, version } = accessCache(db)
      const key = id === undefined ? `owner:${owner}` : `account:${id}`
      const hit = cache.get(key, version)
      // seeSession and keepCreated extend the set only for this request.
      if (hit) return { ...hit, people: new Set(hit.people) }
      const account =
        id === undefined
          ? accountByPerson(db, owner ?? '')
          : accountById(db, id)
      if (account === null) return none
      const access = {
        account: account.id,
        self: account.person,
        people: new Set(accessOf(db, account.id).map((a) => a.person)),
      }
      cache.set(key, version, access)
      return { ...access, people: new Set(access.people) }
    })
  })

const textList = (value: unknown): readonly string[] =>
  isSequence(value as never)
    ? (value as readonly unknown[]).filter((v) => typeof v === 'string')
    : []

/** The Session's Dono and Presentes, from its frontmatter. */
const sessionPeople = (front: YamlMapping) => {
  const owner = front.get('owner')
  return {
    owner: typeof owner === 'string' ? owner : null,
    attendees: textList(front.get('attendees')),
  }
}

const sees = (access: Access, front: YamlMapping): boolean => {
  const { owner, attendees } = sessionPeople(front)
  if (attendees.includes(access.self)) return true
  // A Session from before #131 has no Dono: a Presente kept stands in.
  return owner === null
    ? attendees.some((p) => access.people.has(p))
    : access.people.has(owner)
}

/** Whether the request may see the Session, by its frontmatter. */
export const canSeeSession = (front: YamlMapping): Effect.Effect<boolean> =>
  Effect.map(AccountAccess, (access) => access === null || sees(access, front))

/** As `canSeeSession`, for a Session the request goes on to read or
 * change: its Dono and Presentes join what the request sees, so the
 * operation can name them (a Presente that is not hers redoes it too). */
export const seeSession = (front: YamlMapping): Effect.Effect<boolean> =>
  Effect.map(AccountAccess, (access) => {
    if (access === null) return true
    if (!sees(access, front)) return false
    const { owner, attendees } = sessionPeople(front)
    for (const person of [...(owner === null ? [] : [owner]), ...attendees])
      access.people.add(person)
    return true
  })

/** The request's Conta keeps the Pessoa it just created. */
export const keepCreated = (slug: string) =>
  Effect.gen(function* () {
    const access = yield* accountBehind
    if (access === null) return
    yield* writeAccounts((db) => grantRole(db, access.account, slug, 'keeper'))
    access.people.add(slug)
  })

/** The Conta that is the Pessoa `owner` (a Session's Dono) keeps the
 * Pessoa `slug`: a guest of her Session link. None when she has no Conta. */
export const keepFor = (owner: string | null, slug: string) =>
  Effect.gen(function* () {
    if (owner === null || !(yield* existingUsers)) return
    yield* writeAccounts((db) => {
      const account = accountByPerson(db, owner)
      if (account !== null) grantRole(db, account.id, slug, 'keeper')
    })
  })

// The Lista do Finder [watchlist] (#564): the Watchlist a Pessoa keeps in filmes, `watchlist:` in her file's
// frontmatter, one entry per film:
//
//     watchlist:
//     - {film: tt9000301, label: Jardim Suspenso, date: '2026-11-20', added_by: teo}
//
// `added_by` is the slug of who put it there: herself, or someone else (a Dono for a guest). It loads into the
// `watchlist` table with the imports' entries, its fato_id starting with `filmes:` and its Fonte "filmes" (or
// "filmes, por <slug>" when someone else added it), so no import replaces it and the Watchlist signal reads it like
// the others.

/** A film on the Lista do Finder. */
export interface WatchlistEntry {
  /** A film (tt...). */
  readonly film: string
  /** Its title, as it was. */
  readonly label: string
  readonly date: string
  /** The slug of who added it. */
  readonly addedBy: string
}

/** The start of a Lista do Finder fato_id, and its Fonte. */
export const FILMES_SOURCE = 'filmes'

/** The services whose watchlist an import brings, by the start of the
 * fato_id of its entries. */
export const WATCHLIST_SERVICES: Readonly<Record<string, string>> = {
  letterboxd: 'Letterboxd',
  trakt: 'Trakt',
  simkl: 'Simkl',
  myanimelist: 'MyAnimeList',
  kitsu: 'Kitsu',
  anilist: 'AniList',
  tvtime: 'TV Time',
  imdb: 'IMDb',
}

const KEYS = ['film', 'label', 'date', 'added_by'] as const

const text = (item: YamlMapping, key: string) =>
  pyStrValue(item.get(key) ?? null)

/** The entries of `watchlist:`; one out of format is `invalid_data`. */
const decodeWatchlist = (
  file: string,
  list: readonly YamlValue[],
): Effect.Effect<WatchlistEntry[], EngineError> =>
  Effect.suspend(() => {
    const entries: WatchlistEntry[] = []
    for (const item of list) {
      if (
        !isMapping(item) ||
        KEYS.some((key) => item.get(key) === undefined) ||
        !text(item, 'film').startsWith('tt') ||
        !isIsoDate(text(item, 'date'))
      )
        return Effect.fail(
          engineError(
            'invalid_data',
            `${file}: entrada da lista precisa de filme (tt...), rótulo, data e quem pôs: ${pyReprValue(item)}`,
          ),
        )
      entries.push({
        film: text(item, 'film'),
        label: text(item, 'label'),
        date: text(item, 'date'),
        addedBy: text(item, 'added_by'),
      })
    }
    return Effect.succeed(entries)
  })

/** `watchlist:` as the file keeps it. */
const encodeWatchlist = (entries: readonly WatchlistEntry[]): YamlValue[] =>
  entries.map(({ film, label, date, addedBy }) =>
    fields({ film, label, date, added_by: addedBy }),
  )

export const watchlistId = (slug: string, entry: WatchlistEntry): string =>
  factId(FILMES_SOURCE, slug, entry.film, entry.date, entry.addedBy)

/** The Fonte of her entry: "filmes", or "filmes, por <slug>" when someone
 * else added it. */
const sourceOf = (slug: string, entry: WatchlistEntry) =>
  entry.addedBy === slug
    ? FILMES_SOURCE
    : `${FILMES_SOURCE}, por ${entry.addedBy}`

/** Inserts her Lista do Finder into `watchlist`. */
export const insertWatchlist = (
  db: Connection,
  person: Person,
): Effect.Effect<void, SqliteError> =>
  Effect.forEach(
    person.watchlist,
    (entry) =>
      db.run(
        'INSERT OR IGNORE INTO watchlist (fato_id, pessoa, filme_id, data, fonte) VALUES (?, ?, shown_title(?), ?, ?)',
        watchlistId(person.slug, entry),
        person.slug,
        entry.film,
        entry.date,
        sourceOf(person.slug, entry),
      ),
    { discard: true },
  )

/** Deletes the rows of the Lista do Finder: one Pessoa's, or everyone's. */
export const DELETE_WATCHLIST = (one: boolean): string =>
  `DELETE FROM watchlist WHERE ${one ? 'pessoa = ? AND ' : ''}fato_id LIKE '${FILMES_SOURCE}:%'`

// The Pessoas of filmes-dados: one file `people/<slug>.md` each (`filmes/dados/pessoas.py`). Read them all, find
// one by slug, name or alias, create one, and write one back.
//
// Every message is the Python engine's, word for word (a key is named as the Portuguese file had it). Two point at
// something else in an English file: the link and level hints list the English values, and a body line names
// `people/<slug>.md`.

const invalid = (message: string) => engineError('invalid_data', message)

/** The Pessoas' folder inside filmes-dados. */
export const PEOPLE_FOLDER = 'people'

/** `people/<slug>.md`: where a Pessoa is, relative to filmes-dados. */
export const personFile = (slug: string): string =>
  `${PEOPLE_FOLDER}/${slug}.md`

/** Code point order, as Python sorts str and paths. */
const byCodePoint = (a: string, b: string): number => {
  const x = Array.from(a)
  const y = Array.from(b)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = (x[i]?.codePointAt(0) ?? 0) - (y[i]?.codePointAt(0) ?? 0)
    if (d !== 0) return d
  }
  return x.length - y.length
}

const field = (map: YamlMapping, key: string): YamlValue | undefined =>
  map.get(key)

/** `item.get(key)` of a mapping item, after `isinstance(item, dict)`. */
const has = (item: YamlMapping, keys: readonly string[]) =>
  keys.every((key) => pyTruthy(item.get(key)))

const validDate = (value: YamlValue | undefined) =>
  value !== undefined && isIsoDate(pyStrValue(value))

const decodeVeto = (
  file: string,
  item: YamlValue,
): Effect.Effect<Veto, EngineError> => {
  if (!isMapping(item) || !has(item, ['text', 'target', 'date']))
    return Effect.fail(
      invalid(
        `${file}: Veto precisa de texto, alvo e data: ${pyReprValue(item)}`,
      ),
    )
  const date = item.get('date') ?? null
  if (!validDate(date))
    return Effect.fail(
      invalid(`${file}: data do Veto inválida: ${pyReprValue(date)}`),
    )
  const target = pyStrValue(item.get('target') ?? null)
  const label = item.get('label')
  return Effect.succeed({
    text: pyStrValue(item.get('text') ?? null),
    target,
    label: pyTruthy(label) && label !== undefined ? pyStrValue(label) : target,
    date: pyStrValue(date),
    ...(validDate(item.get('edited'))
      ? { edited: pyStrValue(item.get('edited') ?? null) }
      : {}),
  })
}

const isLink = (value: YamlValue | undefined): value is Adjustment['link'] =>
  typeof value === 'string' && (LINKS as readonly string[]).includes(value)

const isLevel = (value: YamlValue | undefined): value is Adjustment['level'] =>
  typeof value === 'string' &&
  value !== 'normal' &&
  (LEVELS as readonly string[]).includes(value)

const decodeAdjustments = (
  file: string,
  list: readonly YamlValue[],
): Effect.Effect<Adjustment[], EngineError> =>
  Effect.suspend(() => {
    const adjustments: Adjustment[] = []
    for (const item of list) {
      if (!isMapping(item) || !has(item, ['link', 'level', 'date']))
        return Effect.fail(
          invalid(
            `${file}: Ajuste precisa de elo, nivel e data: ${pyReprValue(item)}`,
          ),
        )
      const link = item.get('link')
      const level = item.get('level')
      const date = item.get('date')
      if (!isLink(link))
        return Effect.fail(
          invalid(
            `${file}: elo do Ajuste inválido: ${pyReprValue(link ?? null)} (use ${LINKS.join(', ')})`,
          ),
        )
      if (!isLevel(level))
        return Effect.fail(
          invalid(
            `${file}: nível do Ajuste inválido: ${pyReprValue(level ?? null)} (use none, low ou high)`,
          ),
        )
      if (!validDate(date))
        return Effect.fail(
          invalid(
            `${file}: data do Ajuste inválida: ${pyReprValue(date ?? null)}`,
          ),
        )
      if (adjustments.some((a) => a.link === link))
        return Effect.fail(
          invalid(`${file}: mais de um Ajuste para o elo ${link}`),
        )
      adjustments.push({ link, level, date: pyStrValue(date ?? null) })
    }
    return Effect.succeed(adjustments)
  })

const decodeOpenQuestions = (
  file: string,
  list: readonly YamlValue[],
): Effect.Effect<OpenQuestion[], EngineError> =>
  Effect.suspend(() => {
    const questions: OpenQuestion[] = []
    for (const item of list) {
      if (!isMapping(item) || !has(item, ['text', 'date', 'skips']))
        return Effect.fail(
          invalid(
            `${file}: pergunta aberta precisa de texto, data e puladas: ${pyReprValue(item)}`,
          ),
        )
      const date = item.get('date')
      if (!validDate(date))
        return Effect.fail(
          invalid(
            `${file}: data da pergunta aberta inválida: ${pyReprValue(date ?? null)}`,
          ),
        )
      const skips = item.get('skips') ?? null
      const count = isPyInt(skips) ? Number(skips.int) : Number.NaN
      if (!(count >= 1 && count < SKIPS_TO_DROP))
        return Effect.fail(
          invalid(
            `${file}: puladas da pergunta aberta inválido: ${pyReprValue(skips)} ` +
              `(de 1 a ${SKIPS_TO_DROP - 1}; pulada ${SKIPS_TO_DROP} vezes, sai)`,
          ),
        )
      const subjectValue = item.get('subject')
      const subject =
        subjectValue !== undefined && pyTruthy(subjectValue)
          ? pyStrValue(subjectValue)
          : null
      const labelValue = item.get('label')
      const question: OpenQuestion = {
        text: pyStrValue(item.get('text') ?? null),
        date: pyStrValue(date ?? null),
        skips: count,
        subject,
        label:
          subject === null
            ? null
            : labelValue !== undefined && pyTruthy(labelValue)
              ? pyStrValue(labelValue)
              : subject,
      }
      if (questions.some((q) => sameQuestion(q, question)))
        return Effect.fail(
          invalid(
            `${file}: pergunta aberta repetida: ${pyReprValue(item.get('text') ?? null)}`,
          ),
        )
      questions.push(question)
    }
    return Effect.succeed(questions)
  })

const isSetupStep = (value: YamlValue): value is SetupStep =>
  typeof value === 'string' &&
  (SETUP_STEPS as readonly string[]).includes(value)

/** The setup guide's skipped steps; one that is not a step is
 * `invalid_data`, and a repeated one counts once. */
const decodeSkippedSetup = (
  file: string,
  list: readonly YamlValue[],
): Effect.Effect<SetupStep[], EngineError> =>
  Effect.suspend(() => {
    const steps: SetupStep[] = []
    for (const item of list) {
      if (!isSetupStep(item))
        return Effect.fail(
          invalid(
            `${file}: passo pulado inválido: ${pyReprValue(item)} (use ${SETUP_STEPS.join(', ')})`,
          ),
        )
      if (!steps.includes(item)) steps.push(item)
    }
    return Effect.succeed(steps)
  })

/** The Perfil is public unless `profile.public` is `false` (#591); her Histórico shows unless `profile.show_history` is
 * `false` (#1743). The switch was `show_watched` (#1677), for her watched marks: a file that still has it turned off keeps
 * her Histórico hidden. */
const decodeProfile = (value: YamlValue | undefined): Profile => ({
  public: !(isMapping(value) && value.get('public') === false),
  showHistory: !(
    isMapping(value) &&
    (value.get('show_history') ?? value.get('show_watched')) === false
  ),
})

/** Her `profile:`, only the switches turned off. */
const encodeProfile = (profile: Profile) => {
  const front = new Map<string, YamlValue>()
  if (!profile.public) front.set('public', false)
  if (!profile.showHistory) front.set('show_history', false)
  return front
}

/** Her `settings:` (#1000), checked; nothing when she set none. */
const decodeSettings = (
  file: string,
  value: YamlValue | undefined,
): Effect.Effect<{ settings?: ChoiceSettings }, EngineError> => {
  if (value === undefined || value === null) return Effect.succeed({})
  const settings = checkSettings(yamlToJson(value))
  return typeof settings === 'string'
    ? Effect.fail(invalid(`${file}: settings: ${settings}`))
    : Effect.succeed(isEmpty(settings) ? {} : { settings })
}

/** Each `audio_profile:` key and its field in the profile. */
const AUDIO_PROFILE_KEYS = [
  ['theme', 'theme'],
  ['anime_audio', 'animeAudio'],
  ['anime_voices', 'animeVoices'],
  ['skip_filler', 'skipFiller'],
  ['audio_languages', 'audioLanguages'],
  ['only_audio_languages', 'onlyAudioLanguages'],
  ['preferred_audio_language', 'preferredAudioLanguage'],
  ['fallback_audio_language', 'fallbackAudioLanguage'],
  ['subtitle_language', 'subtitleLanguage'],
  ['subtitle_fallbacks', 'subtitleFallbacks'],
  ['only_subtitle_languages', 'onlySubtitleLanguages'],
  ['autoplay', 'autoplay'],
  ['auto_skip', 'autoSkip'],
  ['hide_spoilers', 'hideSpoilers'],
  ['max_resolution', 'maxResolution'],
  ['subtitles_only_when_audio_differs', 'subtitlesOnlyWhenAudioDiffers'],
  ['subtitle_scale', 'subtitleScale'],
  ['subtitle_color', 'subtitleColor'],
  ['subtitle_autosync', 'subtitleAutosync'],
  ['subtitle_edge', 'subtitleEdge'],
  ['subtitle_edge_width', 'subtitleEdgeWidth'],
  ['subtitle_edge_color', 'subtitleEdgeColor'],
  ['subtitle_background', 'subtitleBackground'],
  ['subtitle_background_color', 'subtitleBackgroundColor'],
  ['subtitle_font', 'subtitleFont'],
  ['subtitle_position', 'subtitlePosition'],
] as const satisfies ReadonlyArray<readonly [string, keyof PlaybackProfile]>

/** What her file keeps: what is not the default, and her audio list only when
 * the preferred and the alternative do not say it all. */
const profileOverrides = (profile: PlaybackProfile) =>
  AUDIO_PROFILE_KEYS.filter(([, key]) =>
    key === 'audioLanguages'
      ? !pairSaysAll(profile)
      : !sameValue(profile[key], DEFAULT_AUDIO_PROFILE[key]) &&
        !(key === 'theme' && profile.theme === 'system') &&
        !(key === 'animeAudio' && profile.animeAudio === 'default'),
  )

const decodeAudioProfile = (
  file: string,
  value: YamlValue | undefined,
): Effect.Effect<{ audioProfile?: PlaybackProfile }, EngineError> => {
  if (value === undefined || value === null) return Effect.succeed({})
  if (!isMapping(value))
    return Effect.fail(invalid(`${file}: audio_profile: informe um mapa`))
  const raw: Record<string, unknown> = {
    ...DEFAULT_AUDIO_PROFILE,
    // The two fields of a look saved before #3944.
    ...savedLook(value.get('subtitle_size'), value.get('subtitle_style')),
  }
  for (const [key, field] of AUDIO_PROFILE_KEYS)
    if (value.has(key)) raw[field] = yamlToJson(value.get(key) ?? null)
  const profile = checkPlaybackProfile(raw)
  if (typeof profile === 'string')
    return Effect.fail(invalid(`${file}: audio_profile: ${profile}`))
  return Effect.succeed(
    profileOverrides(profile).length ? { audioProfile: profile } : {},
  )
}

const yamlNumber = (value: number) =>
  Number.isInteger(value) ? pyInt(value) : pyFloat(value)

const encodeAudioProfile = (
  front: Map<string, YamlValue>,
  profile = DEFAULT_AUDIO_PROFILE,
  unknown?: YamlMapping,
) => {
  const values = new Map<string, YamlValue>(unknown)
  for (const [key, field] of profileOverrides(profile)) {
    if (field === 'skipFiller') {
      if (profile.skipFiller?.length) values.set(key, [...profile.skipFiller])
      continue
    }
    if (field === 'animeVoices') {
      if (profile.animeVoices)
        values.set(key, new Map(Object.entries(profile.animeVoices)))
      continue
    }
    const value = profile[field]
    if (value === undefined) continue
    values.set(key, typeof value === 'number' ? yamlNumber(value) : value)
  }
  if (values.size) front.set('audio_profile', values)
}

/** Her `title_names:` (#4187); nothing without a choice. */
const decodeTitleNames = (
  file: string,
  value: YamlValue | undefined,
): Effect.Effect<{ titleNames?: TitleNames }, EngineError> => {
  if (value === undefined || value === null) return Effect.succeed({})
  const names = checkTitleNames(yamlToJson(value))
  if (typeof names === 'string')
    return Effect.fail(invalid(`${file}: title_names: ${names}`))
  return Effect.succeed(isDefaultNames(names) ? {} : { titleNames: names })
}

/** Every key `decodeParts` reads. A new one goes here too: without it, the
 * file would keep the old value after she takes the choice back. */
const PERSON_KEYS: ReadonlySet<string> = new Set([
  'name',
  'aliases',
  'owner',
  'email',
  'admin',
  'vetoes',
  'adjustments',
  'open_questions',
  'imports',
  'skipped_setup',
  'watchlist',
  'profile',
  'settings',
  'audio_profile',
  'title_names',
  'playback_ratings',
  'playback_events',
  'playback_positions',
  'birth_year',
  'swipe_tutorial_version',
  'swipe_tutorial',
  'avatar',
  'trakt_edits',
  'hidden_sessions',
  'hidden_progress',
])

const AUDIO_KEYS: ReadonlySet<string> = new Set([
  ...AUDIO_PROFILE_KEYS.map(([key]) => key),
  // Of before #3944, read as the scale and the look.
  'subtitle_size',
  'subtitle_style',
])

const without = (map: YamlMapping, known: ReadonlySet<string>): YamlMapping =>
  new Map([...map].filter(([key]) => !known.has(key)))

/** What her file says that this version does not know; nothing when it knows
 * it all. */
const decodeUnknown = (frontmatter: YamlMapping): Pick<Person, 'unknown'> => {
  const profile = frontmatter.get('audio_profile')
  const unknown = {
    front: without(frontmatter, PERSON_KEYS),
    audioProfile: isMapping(profile)
      ? without(profile, AUDIO_KEYS)
      : new Map<string, YamlValue>(),
  }
  return unknown.front.size + unknown.audioProfile.size === 0 ? {} : { unknown }
}

/** Her `birth_year:` (#1116): a whole year; nothing when absent. */
const decodeBirthYear = (
  file: string,
  value: YamlValue | undefined,
): Effect.Effect<{ birthYear?: number }, EngineError> => {
  if (value === undefined || value === null) return Effect.succeed({})
  const year = yamlToJson(value)
  return typeof year === 'number' && Number.isInteger(year)
    ? Effect.succeed({ birthYear: year })
    : Effect.fail(invalid(`${file}: birth_year: ${pyReprValue(value)}`))
}

/** Her `swipe_tutorial:` (#1341): the day, as written; nothing when
 * absent. */
const decodeSwipeTutorial = (
  file: string,
  value: YamlValue | undefined,
): Effect.Effect<{ swipeTutorial?: string }, EngineError> => {
  if (value === undefined || value === null) return Effect.succeed({})
  return validDate(value)
    ? Effect.succeed({ swipeTutorial: pyStrValue(value) })
    : Effect.fail(invalid(`${file}: swipe_tutorial: ${pyReprValue(value)}`))
}

/** An Avatar's id: a file name of the gallery, maybe under one folder
 * (`fox`, `anime/amber`). Which ids exist is the gallery's, not the engine's. */
export const AVATAR_ID =
  /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/

const decodeAvatar = (
  file: string,
  value: YamlValue | undefined,
): Effect.Effect<{ avatar?: string }, EngineError> => {
  if (value === undefined || value === null) return Effect.succeed({})
  const id = pyStrValue(value)
  return AVATAR_ID.test(id)
    ? Effect.succeed({ avatar: id })
    : Effect.fail(invalid(`${file}: avatar: ${pyReprValue(value)}`))
}

/** Her `trakt_edits:` (#1745); nothing when she has none. */
const decodeTraktEditsOf = (
  file: string,
  list: readonly YamlValue[],
): Effect.Effect<{ traktEdits?: TraktEdit[] }, EngineError> =>
  Effect.map(decodeTraktEdits(file, list), (edits) =>
    edits.length === 0 ? {} : { traktEdits: edits },
  )

/** `frente.get(key) or []`, iterated as Python would. */
const listOf = (map: YamlMapping, key: string): readonly YamlValue[] => {
  const value = field(map, key)
  return value !== undefined && pyTruthy(value) ? pyIterate(value) : []
}

/** A Pessoa from the parts of her file (`pessoas._ler`). `file` names
 * the file in the errors and gives the slug. */
const decodeParts = (
  file: string,
  frontmatter: YamlValue,
  body: string,
): Effect.Effect<Person, EngineError> =>
  Effect.gen(function* () {
    if (!isMapping(frontmatter)) {
      // Python's `"nome" not in frente` on a list or a str; anything else
      // has no `.get`.
      const named = isSequence(frontmatter)
        ? frontmatter.includes('name')
        : typeof frontmatter === 'string' && frontmatter.includes('name')
      if (
        !named &&
        (isSequence(frontmatter) || typeof frontmatter === 'string')
      )
        return yield* invalid(`${file}: falta o campo nome`)
      return yield* Effect.die(
        new TypeError(`the frontmatter of ${file} is not a mapping`),
      )
    }
    const name = frontmatter.get('name')
    if (name === undefined) return yield* invalid(`${file}: falta o campo nome`)
    const email = frontmatter.get('email')
    const swipeTutorialVersion = frontmatter.get('swipe_tutorial_version')
    const list = (key: string) => listOf(frontmatter, key)
    const vetoes: Veto[] = []
    for (const item of list('vetoes'))
      vetoes.push(yield* decodeVeto(file, item))
    return {
      slug: basename(file, '.md'),
      name: pyStrValue(name),
      aliases: list('aliases').map(pyStrValue),
      owner: pyTruthy(frontmatter.get('owner')),
      email: email === undefined || email === null ? null : pyStrValue(email),
      admin: pyTruthy(frontmatter.get('admin')),
      vetoes,
      adjustments: yield* decodeAdjustments(file, list('adjustments')),
      openQuestions: yield* decodeOpenQuestions(file, list('open_questions')),
      imports: list('imports'),
      skippedSetup: yield* decodeSkippedSetup(file, list('skipped_setup')),
      watchlist: yield* decodeWatchlist(file, list('watchlist')),
      profile: decodeProfile(frontmatter.get('profile')),
      ...(yield* decodeSettings(file, frontmatter.get('settings'))),
      ...(yield* decodeAudioProfile(file, frontmatter.get('audio_profile'))),
      ...(yield* decodeTitleNames(file, frontmatter.get('title_names'))),
      ...(yield* decodeBirthYear(file, frontmatter.get('birth_year'))),
      ...(typeof swipeTutorialVersion === 'string' && { swipeTutorialVersion }),
      ...(yield* decodeSwipeTutorial(file, frontmatter.get('swipe_tutorial'))),
      ...(yield* decodeAvatar(file, frontmatter.get('avatar'))),
      ...(yield* decodeTraktEditsOf(file, list('trakt_edits'))),
      ...decodePlayback(frontmatter),
      ...decodeUnknown(frontmatter),
      hiddenSessions: list('hidden_sessions').map(pyStrValue),
      body,
    }
  })

const integer = (value: YamlValue | undefined) =>
  isPyInt(value) && typeof value.int === 'number' ? value.int : undefined
/** Where she stopped. A title removed before #3464 kept it: it starts over. */
const decodePlace = (entry: YamlMapping) =>
  entry.get('dismissed') === true
    ? { position: 0, dismissed: true }
    : { position: integer(entry.get('position')), dismissed: undefined }

/** The other Episodes of the series, none from a document of before #3993. */
const decodePlaces = (entry: YamlMapping) =>
  listOf(entry, 'places').flatMap((item) => {
    if (!isMapping(item)) return []
    const episode = item.get('episode')
    const household = item.get('household')
    const position = integer(item.get('position'))
    if (typeof episode !== 'string' || typeof household !== 'string') return []
    if (position === undefined) return []
    const at = integer(item.get('at'))
    const duration = integer(item.get('duration'))
    return [{ episode, household, position, at, duration }]
  })

function playbackTimes(times: YamlValue | undefined) {
  const result = new Map<string, number>()
  if (isMapping(times))
    for (const [key, value] of times) {
      const time = integer(value)
      if (time !== undefined) result.set(key, time)
    }
  return result
}

function decodePlayback(frontmatter: YamlMapping) {
  const playbackRatings = playbackTimes(frontmatter.get('playback_ratings'))
  const hidden = frontmatter.get('hidden_progress')
  // Earlier lists recorded no instant. Keep those titles hidden until new activity.
  const hiddenProgress = isSequence(hidden)
    ? new Map(hidden.map((id) => [pyStrValue(id), 0]))
    : playbackTimes(hidden)
  const playbackEvents = listOf(frontmatter, 'playback_events').map(pyStrValue)
  const list = listOf(frontmatter, 'playback_positions')
  const playbackPositions = list.flatMap((entry) => {
    if (!isMapping(entry)) return []
    const film = entry.get('film')
    const household = entry.get('household')
    const { position, dismissed } = decodePlace(entry)
    const episode = entry.get('episode')
    const revision = integer(entry.get('revision')) ?? 0
    if (typeof film !== 'string' || typeof household !== 'string') return []
    if (position === undefined) return []
    const id = entry.get('checkpoint')
    const checkpoint = typeof id === 'string' ? id : undefined
    const at = integer(entry.get('at'))
    const duration = integer(entry.get('duration'))
    const point = {
      film,
      household,
      position,
      revision,
      checkpoint,
      at,
      duration,
      dismissed,
    }
    if (typeof episode !== 'string') return [point]
    const completed = entry.get('completed') === true
    const places = decodePlaces(entry)
    return [{ ...point, episode, completed, ...(places.length && { places }) }]
  })
  return { playbackRatings, playbackEvents, playbackPositions, hiddenProgress }
}

/** A Pessoa from the text of her file. `file` names the file in the
 * errors and gives the slug. */
export const decodePerson = (
  file: string,
  text: string,
): Effect.Effect<Person, EngineError> =>
  Effect.flatMap(parseMarkdown(file, text), ({ frontmatter, body }) =>
    decodeParts(file, frontmatter, body),
  )

/** `decodePerson` for a caller that does not run Effect (the login's Dono
 * lookup): the Pessoa, or the `EngineError` thrown. */
export const decodePersonSync = (file: string, text: string): Person =>
  Effect.runSync(decodePerson(file, text))

/** A Pessoa's file, read: `people/<slug>.md`, or that file's absolute
 * path inside filmes-dados. */
export const readPerson = (
  file: string,
): Effect.Effect<Person, EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = isAbsolute(file)
      ? relative(yield* store.locate(''), file)
          .split(sep)
          .join('/')
      : file
    const { frontmatter, body } = yield* readMarkdown(path)
    return yield* decodeParts(yield* store.locate(path), frontmatter, body)
  })

/** The Pessoa of a slug, from her file; a missing filmes-dados is
 * `missing_data`. */
export const readPersonBySlug = (
  slug: string,
): Effect.Effect<Person, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    Effect.andThen(store.ready, readPerson(personFile(slug))),
  )

/** Her age today, as `childAgeOn`. */
export const childAgeOf = (
  person: Person,
): Effect.Effect<number | null, never, Run> =>
  Effect.map(requestToday, (today) => childAgeOn(person.birthYear, today))

/** The youngest child among `slugs` (the Presentes), with her name; null
 * with none. On a tie, the first. */
export const youngestChild = (slugs: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    let youngest: { readonly age: number; readonly name: string } | null = null
    for (const slug of slugs) {
      const person = yield* readPersonBySlug(slug)
      if (person.owner) continue
      const age = yield* childAgeOf(person)
      if (age !== null && (youngest === null || age < youngest.age))
        youngest = { age, name: person.name }
    }
    return youngest
  })

function encodeQuestion(q: Person['openQuestions'][number]) {
  const { text, subject, label, date, skips } = q
  return fields({
    text,
    ...(subject && { subject, label }),
    date,
    skips: pyInt(skips),
  })
}

function fields(values: Record<string, YamlValue | undefined>) {
  const row = new Map<string, YamlValue>()
  for (const [key, value] of Object.entries(values))
    if (value !== undefined) row.set(key, value)
  return row
}

const optionalInt = (value: number | undefined) =>
  value === undefined ? undefined : pyInt(value)

function encodePlayback(front: Map<string, YamlValue>, person: Person) {
  for (const [key, times] of [
    ['playback_ratings', person.playbackRatings],
    ['hidden_progress', person.hiddenProgress],
  ] as const)
    if (times?.size)
      front.set(key, new Map([...times].map(([id, at]) => [id, pyInt(at)])))
  if (person.playbackEvents?.length)
    front.set('playback_events', [...person.playbackEvents])
  if (person.playbackPositions?.length)
    front.set(
      'playback_positions',
      person.playbackPositions.map((p) =>
        fields({
          ...p,
          position: pyInt(p.position),
          duration: optionalInt(p.duration),
          revision: pyInt(p.revision),
          at: optionalInt(p.at),
          completed: p.completed || undefined,
          places: p.places?.map((place) =>
            fields({
              ...place,
              position: pyInt(place.position),
              at: optionalInt(place.at),
              duration: optionalInt(place.duration),
            }),
          ),
        }),
      ),
    )
}

/** The frontmatter `pessoas.salvar` writes, in its order. */
export const encodePerson = (person: Person): YamlMapping => {
  const front = fields({ name: person.name, aliases: [...person.aliases] })
  if (person.owner) front.set('owner', true)
  if (person.email !== null) front.set('email', person.email)
  if (person.admin) front.set('admin', true)
  const vetoes = person.vetoes.map((v) => fields({ ...v }))
  front.set('vetoes', vetoes)
  const adjustments = person.adjustments.map((a) => fields({ ...a }))
  if (adjustments.length) front.set('adjustments', adjustments)
  if (person.openQuestions.length > 0)
    front.set('open_questions', person.openQuestions.map(encodeQuestion))
  front.set('imports', [...person.imports])
  if (person.skippedSetup.length > 0)
    front.set('skipped_setup', [...person.skippedSetup])
  if (person.watchlist.length > 0)
    front.set('watchlist', encodeWatchlist(person.watchlist))
  const profile = encodeProfile(person.profile)
  if (profile.size > 0) front.set('profile', profile)
  if (person.settings !== undefined && !isEmpty(person.settings))
    front.set('settings', encodeSettings(person.settings))
  encodeAudioProfile(front, person.audioProfile, person.unknown?.audioProfile)
  if (person.titleNames !== undefined)
    front.set('title_names', fields({ ...person.titleNames }))
  encodePlayback(front, person)
  if (person.birthYear !== undefined)
    front.set('birth_year', pyInt(person.birthYear))
  if (person.swipeTutorialVersion !== undefined)
    front.set('swipe_tutorial_version', person.swipeTutorialVersion)
  if (person.swipeTutorial !== undefined)
    front.set('swipe_tutorial', person.swipeTutorial)
  if (person.avatar !== undefined) front.set('avatar', person.avatar)
  if (person.traktEdits !== undefined && person.traktEdits.length > 0)
    front.set('trakt_edits', encodeTraktEdits(person.traktEdits))
  if (person.hiddenSessions !== undefined && person.hiddenSessions.length > 0)
    front.set('hidden_sessions', [...person.hiddenSessions])
  for (const [key, value] of person.unknown?.front ?? []) front.set(key, value)
  return front
}

/** What a file has from the sign-up on: it says who she is, and nothing she
 * would miss. */
const IDENTITY = new Set([
  'name',
  'owner',
  'email',
  'admin',
  'profile',
  'skipped_setup',
  'swipe_tutorial',
  'swipe_tutorial_version',
])

const isBlank = (value: YamlValue) =>
  value === null ||
  value === false ||
  (isSequence(value) && value.length === 0) ||
  (isMapping(value) && value.size === 0)

/** Whether her file has anything of hers besides who she is. It reads the
 * file as written: what `decodePerson` drops counts too. */
export const hasContent = (slug: string) =>
  Effect.map(
    readMarkdown(personFile(slug)),
    ({ frontmatter, body }) =>
      !isMapping(frontmatter) ||
      [...frontmatter].some(
        ([key, value]) =>
          !(typeof key === 'string' && IDENTITY.has(key)) && !isBlank(value),
      ) ||
      body.split('\n').some((line) => /^(?!#)\S/u.test(line.trim())),
  )

/** Every Pessoa, by file name (`pessoas.ler_todas`). Several may be Donos
 * (#131): each logs in to the app and the MCP with her own email. */
export const readPeople: Effect.Effect<
  readonly Person[],
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const store = yield* DataStore
  yield* store.ready
  const prefix = `${PEOPLE_FOLDER}/`
  const files = (yield* store.list(PEOPLE_FOLDER))
    .filter(
      (path) =>
        path.endsWith('.md') && !path.slice(prefix.length).includes('/'),
    )
    .sort(byCodePoint)
  return yield* Effect.forEach(files, readPerson)
})

/** The Pessoas the request's Conta sees (#516), by file name: every one
 * without a Conta. The lists of the app read these, and every Pessoa
 * picker. A logged-in Dono of before sign-up with no Conta yet (#920) sees
 * what her first login would keep (#815): never a Pessoa a sign-up Conta
 * has Acesso to, the other Conta's own Pessoa above all. */
export const readVisiblePeople: Effect.Effect<
  readonly Person[],
  EngineError,
  DataStore | Environment
> = Effect.gen(function* () {
  const people = yield* readPeople
  const access = yield* AccountAccess
  if (access !== null) return people.filter((p) => access.people.has(p.slug))
  const owner = yield* Owner
  if (owner === null || !(yield* existingUsers)) return people
  const taken = yield* readAccounts(
    (db) =>
      new Set(
        people
          .filter((p) => p.slug !== owner && !keptBeforeSignUp(db, p.slug))
          .map((p) => p.slug),
      ),
  )
  return people.filter((p) => !taken.has(p.slug))
})

/** The Pessoa by slug, name or alias, ignoring case (`pessoas.resolver`).
 * "dono" is the request's Dono: the logged-in Pessoa (`Owner`), or, with no
 * login (the CLI, the oracle), the first Dono by slug, as `ownerOf`. */
export const resolvePerson = (
  name: string,
): Effect.Effect<Person, EngineError, DataStore> =>
  Effect.gen(function* () {
    const wanted = casefold(pyStrip(name))
    const people = yield* readPeople
    let found: readonly Person[]
    if (wanted === 'dono') {
      const owner = yield* Owner
      const donos = people.filter((p) =>
        owner === null ? p.owner : p.slug === owner,
      )
      if (donos.length === 0)
        return yield* engineError(
          'unknown_person',
          'nenhuma Pessoa tem dono: true no repo de dados',
        )
      found = donos.slice(0, 1)
    } else {
      // A Pessoa the Conta cannot see is not there for it (#516).
      const access = yield* AccountAccess
      found = people.filter(
        (p) =>
          (access === null || access.people.has(p.slug)) &&
          [p.slug, p.name, ...p.aliases].some((n) => casefold(n) === wanted),
      )
    }
    const [first, ...others] = found
    if (first === undefined)
      return yield* engineError(
        'unknown_person',
        `nenhuma Pessoa se chama '${name}'`,
      )
    if (others.length > 0)
      return yield* engineError(
        'ambiguous_person',
        `'${name}' pode ser mais de uma Pessoa: ${found.map((p) => p.slug).join(', ')}`,
      )
    return first
  })

/** Fails unless `year` may be the birth year of `person` today: never a
 * Dono's, and an age of 0 to 17 (#1116). Also on create (#1222). */
export const checkBirthYear = (
  year: number,
  person: { readonly name: string; readonly owner: boolean },
  today: string,
): Effect.Effect<void, EngineError> => {
  if (person.owner)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `${person.name} é Dono: a idade é só de criança`,
        'owner_child',
      ),
    )
  const thisYear = Number(today.slice(0, 4))
  return Number.isInteger(year) &&
    year <= thisYear &&
    year >= thisYear - CHILD_AGE_MAX - 1
    ? Effect.void
    : Effect.fail(
        engineError(
          'invalid_usage',
          `ano de nascimento de ${thisYear - CHILD_AGE_MAX - 1} a ${thisYear}`,
          'birth_year',
        ),
      )
}

/** The slugs a Casa's document seats: its members, or, of one that cannot be
 * read, every slug its text has. It reads no more of the document than
 * that: `households/Household.ts` reads the rest, and needs the Pessoas to. */
const seatsOf = Effect.fnUntraced(function* (path: string) {
  const content = (yield* (yield* DataStore).read(path)) ?? ''
  const members = yield* parseMarkdown(
    path,
    content.replace(/\r\n?/g, '\n'),
  ).pipe(
    Effect.map(({ frontmatter }) =>
      isMapping(frontmatter) ? frontmatter.get('members') : null,
    ),
    Effect.orElseSucceed(() => null),
  )
  if (!isSequence(members)) return (slug: string) => namesSlug(content, slug)
  const seated = new Set(members.map(String))
  return (slug: string) => seated.has(slug)
})

/** Whether a slug is one no new Pessoa gets (#3205): a Casa keeps its
 * members by slug, and a Session its Pessoas excluídas. */
export const takenSlugs = Effect.gen(function* () {
  const paths = (yield* (yield* DataStore).list('households')).filter((path) =>
    path.endsWith('.md'),
  )
  const seats = yield* Effect.forEach(paths, seatsOf)
  return (slug: string) =>
    isDeletedSlug(slug) || seats.some((seated) => seated(slug))
})

export interface NewPerson {
  readonly name: string
  readonly aliases?: readonly string[]
  /** From the name when missing. */
  readonly slug?: string
  readonly owner?: boolean
  /** A Dono's Google e-mail, for the login; stored in lower case. */
  readonly email?: string
  /** A child's birth year (#1222), checked by `checkBirthYear`. */
  readonly birthYear?: number
  /** Her Conta already holds the slug, her place in a Casa too. */
  readonly held?: boolean
}

/** A Dono's Google e-mail, as the login compares it: lower case, an
 * address, and nobody else's (two Donos with one address would lock both
 * out). `self` is the Pessoa who gets it, whose own address is no clash. */
export const ownerEmail = (
  typed: string | undefined,
  self?: string,
): Effect.Effect<string, EngineError, DataStore> =>
  Effect.gen(function* () {
    const email = typed?.trim().toLowerCase() || null
    if (email === null)
      return yield* engineError(
        'invalid_usage',
        'um Dono precisa do e-mail do Google, para entrar no site',
        'email_required',
      )
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return yield* engineError(
        'invalid_usage',
        `e-mail inválido: '${email}'`,
        'invalid_email',
      )
    const holder = (yield* readPeople).find(
      (p) => p.slug !== self && p.email?.toLowerCase() === email,
    )
    if (holder !== undefined)
      return yield* engineError(
        'invalid_usage',
        `o e-mail '${email}' já é de ${holder.slug}`,
        'email_taken',
      )
    return email
  })

/** A Dono logs in with her Google e-mail, so she needs one; nobody else
 * has one. */
const newOwnerEmail = (
  input: NewPerson,
): Effect.Effect<string | null, EngineError, DataStore> =>
  input.owner
    ? ownerEmail(input.email)
    : input.email?.trim()
      ? Effect.fail(
          engineError(
            'invalid_usage',
            'só um Dono tem e-mail: ele serve para entrar no site',
            'email_not_owner',
          ),
        )
      : Effect.succeed(null)

/** Fails when one of the new Pessoa's names (slug, name, aliases) already
 * finds another Pessoa, compared as `resolvePerson` compares: a request by
 * that name would no longer know whom it means. */
const nameFree = (
  names: readonly string[],
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.gen(function* () {
    const people = yield* readPeople
    for (const name of names.map(pyStrip)) {
      const holder = people.find((p) =>
        [p.slug, p.name, ...p.aliases].some(
          (n) => casefold(n) === casefold(name),
        ),
      )
      if (holder !== undefined)
        return yield* engineError(
          'person_exists',
          `já existe uma Pessoa chamada '${name}': ${holder.slug}`,
          'name_taken',
        )
    }
  })

/** Creates the Pessoa's file (`pessoas.criar`). */
export const createPerson = (
  input: NewPerson,
): Effect.Effect<Person, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const slug = input.slug || personSlug(input.name)
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
      return yield* engineError(
        'invalid_usage',
        `slug inválido: '${slug}' (só letras minúsculas sem acento, números e '-')`,
        'invalid_slug',
      )
    if (slug === 'dono' || casefold(pyStrip(input.name)) === 'dono')
      return yield* engineError(
        'invalid_usage',
        "'dono' é reservado para achar o Dono",
        'reserved_name',
      )
    const store = yield* DataStore
    yield* store.ready
    if (
      (yield* store.read(personFile(slug))) !== null ||
      (!input.held && (yield* takenSlugs)(slug))
    )
      return yield* engineError(
        'person_exists',
        `já existe uma Pessoa com o slug '${slug}'`,
        'slug_taken',
      )
    yield* nameFree([slug, input.name, ...(input.aliases ?? [])])
    const email = yield* newOwnerEmail(input)
    const person: Person = {
      slug,
      name: pyStrip(input.name),
      aliases: [...new Set(input.aliases ?? [])],
      owner: input.owner ?? false,
      email,
      admin: false,
      vetoes: [],
      adjustments: [],
      openQuestions: [],
      imports: [],
      skippedSetup: [],
      watchlist: [],
      profile: { public: true, showHistory: true },
      ...(input.birthYear !== undefined && { birthYear: input.birthYear }),
      body: '',
    }
    yield* savePerson(person)
    return person
  })

/** Her old Ajustes folded into `settings:` (#1300): the file a save
 * writes keeps no `adjustments:`. */
const migratedPerson = (person: Person, weights: Weights): Person => {
  if (person.adjustments.length === 0) return person
  const defaults = defaultValues(weights)
  const settings = foldAdjustments(
    defaults,
    person.settings,
    person.adjustments,
  )
  const { settings: _before, ...rest } = person
  return isEmpty(settings)
    ? { ...rest, adjustments: [] }
    : { ...rest, adjustments: [], settings }
}

/** Writes the Pessoa's file (`pessoas.salvar`), with her old Ajustes
 * folded into her elo weights (#1300). */
export const savePerson = (
  person: Person,
): Effect.Effect<void, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const saved = migratedPerson(person, (yield* Environment).weights)
    yield* store.ready
    yield* writeMarkdown(
      personFile(saved.slug),
      encodePerson(saved),
      saved.body,
    )
  })

// Favorito [favorite] (#660): up to 4 titles a Pessoa picks (films, series and anime, #3197), in her order, in filmes-dados as
// `favorites/<slug>.json` (a list of tconsts). They show on her page and nowhere in the Recomendação: no Fato, no
// Evidência, no semente, and a Favorito without a Nota is no Já visto. The derived table `favorites` mirrors the
// files (the rebuild step, the start-up reload and each write), for "Nos Favoritos de" on the film page (#1174).

/** The most Favoritos a Pessoa has. */
export const FAVORITES_MAX = 4

/** Where her Favoritos live in filmes-dados. */
export const favoritesPath = (slug: string) => `favorites/${slug}.json`

const FAVORITES_FOLDER = 'favorites'

const Stored = Schema.Array(Schema.String)

/** A Favorito as her page shows it. */
export interface FavoriteJson extends TitleKindMark, SecondTitle {
  readonly film: string
  readonly title: string
  readonly year: number | null
}

/** A row of `filmes` (`id`, `titulo`, `ano`, `kind`) as a Favorito. */
export const favoriteJson = (row: Row): FavoriteJson => ({
  film: String(row.id),
  title: String(row.titulo),
  ...secondOf(row),
  year: row.ano === null ? null : Number(row.ano),
  ...titleKindOf(row),
})

/** The ids of a Favoritos file's text; `path` names it in an error. */
const parseFavorites = (
  path: string,
  text: string,
): Effect.Effect<ReadonlyArray<string>, EngineError> =>
  Effect.gen(function* () {
    const invalid = (why: string) =>
      engineError('invalid_data', `${path}: ${why}`)
    const parsed = yield* Effect.try({
      try: () => JSON.parse(text) as unknown,
      catch: (error) => invalid(String(error)),
    })
    return yield* Schema.decodeUnknownEffect(Stored)(parsed).pipe(
      Effect.mapError((error) => invalid(error.message)),
    )
  })

/** Her Favoritos' ids as saved, in her order; none without a file. */
const readFavorites = (
  slug: string,
): Effect.Effect<ReadonlyArray<string>, EngineError, DataStore> =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(favoritesPath(slug))
    return text === null ? [] : yield* parseFavorites(favoritesPath(slug), text)
  })

/** The entries shown of the films, each once. */
const shownOnce = (db: Connection, films: ReadonlyArray<string>) => [
  ...new Set(films.map(db.releases().shown)),
]

/** Her rows of `favorites`, as her file has them. */
export const syncFavorites = (
  db: Connection,
  slug: string,
  films: ReadonlyArray<string>,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* db.run('DELETE FROM favorites WHERE person = ?', slug)
    yield* db.runMany(
      'INSERT INTO favorites (person, position, film) VALUES (?, ?, ?)',
      shownOnce(db, films).map((film, n) => [slug, n + 1, film]),
    )
  })

/** Every `favorites/` file into the table (the rebuild step and the
 * start-up reload). */
export const loadFavorites = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* db.run('DELETE FROM favorites')
    for (const path of yield* store.list(FAVORITES_FOLDER)) {
      const slug = path.slice(FAVORITES_FOLDER.length + 1, -'.json'.length)
      yield* syncFavorites(db, slug, yield* readFavorites(slug))
    }
  })

/** The start-up reload of `favorites`. */
export const reloadFavorites: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadFavorites))

/** What a package's Favoritos (#928) add to hers: the films she lacks,
 * after hers, while there is room under `FAVORITES_MAX`. Two ids of a work (#3377) take one place. `file` is her new
 * `favorites/<slug>.json`, null when none is added, and `films` its list;
 * `kept` counts the ones she already had. */
export const mergedFavorites = (
  { shown }: OtherReleases,
  slug: string,
  from: string,
  text: string,
) =>
  Effect.gen(function* () {
    const incoming = yield* parseFavorites(favoritesPath(from), text)
    const own = yield* readFavorites(slug)
    const hers = new Set(own.map(shown))
    const works = new Set(hers)
    const films = [...own]
    for (const film of incoming) {
      if (
        works.size >= FAVORITES_MAX ||
        works.has(shown(film)) ||
        !/^tt\d+$/.test(film)
      )
        continue
      works.add(shown(film))
      films.push(film)
    }
    const added = films.length - own.length
    return {
      path: favoritesPath(slug),
      films,
      file: added > 0 ? `${JSON.stringify(films, null, 2)}\n` : null,
      added,
      kept: [...new Set(incoming.map(shown))].filter((film) => hers.has(film))
        .length,
    }
  })

/** The columns `favoriteJson` reads. */
export const FAVORITE_COLUMNS = `f.id, ${titlesSql('f')}, f.ano, ${titleKindSql('f')}`

const favoriteOf = (db: Connection, film: string) =>
  Effect.map(
    db.get(`SELECT ${FAVORITE_COLUMNS} FROM filmes f WHERE f.id = ?`, film),
    (row) => (row === undefined ? null : favoriteJson(row)),
  )

/** The films with their title and year, in the order given; a film the
 * Catálogo lacks is `unknown_target`. */
const favoritesJson = (
  db: Connection,
  films: ReadonlyArray<string>,
): Effect.Effect<FavoriteJson[], EngineError | SqliteError> =>
  Effect.forEach(films, (film) =>
    favoriteOf(db, film).pipe(
      Effect.filterOrFail(
        (favorite): favorite is FavoriteJson => favorite !== null,
        () => engineError('unknown_target', `'${film}' não está no Catálogo`),
      ),
    ),
  )

/** Her Favoritos for her page, in her order; one that left the Catálogo
 * is not shown. */
export const favoritesOf = (
  db: Connection,
  slug: string,
): Effect.Effect<FavoriteJson[], EngineError | SqliteError, DataStore> =>
  Effect.flatMap(readFavorites(slug), (films) =>
    Effect.map(
      Effect.forEach(shownOnce(db, films), (film) => favoriteOf(db, film)),
      (all) => all.filter((favorite) => favorite !== null),
    ),
  )

const refused = (message: string, tooMany = false) =>
  Effect.fail(
    engineError(
      'invalid_usage',
      message,
      tooMany ? 'too_many_favorites' : undefined,
    ),
  )

/** Refuses a film twice, or one not a tconst. */
const checkFilms = (films: ReadonlyArray<string>) => {
  if (new Set(films).size !== films.length)
    return refused('o mesmo filme duas vezes nos Favoritos')
  const bad = films.find((film) => !/^tt\d+$/.test(film))
  return bad === undefined
    ? Effect.void
    : refused(`'${bad}' não é um filme (tt...)`)
}

export interface FavoritesSetInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** Her Favoritos in her order, the whole list: what it leaves out goes. */
  readonly films: ReadonlyArray<string>
}

/** Replaces her Favoritos (#660); an empty list takes them all out. */
export const favoritesSet = (input: FavoritesSetInput) =>
  Effect.gen(function* () {
    yield* checkFilms(input.films)
    const person = yield* resolvePerson(input.person)
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: input.author ?? ENGINE_AUTHOR,
        message: `favoritos ${person.slug}: ${input.films.join(', ') || 'nenhum'}`,
      },
      (db) =>
        Effect.gen(function* () {
          if (db === null)
            return yield* engineError(
              'missing_database',
              'os Favoritos precisam do banco para achar os filmes',
            )
          const shown = shownOnce(db, input.films)
          if (shown.length > FAVORITES_MAX)
            return yield* refused(`no máximo ${FAVORITES_MAX} Favoritos`, true)
          const favorites = yield* favoritesJson(db, shown)
          const films = keptIds(
            db.releases(),
            yield* readFavorites(person.slug),
            input.films,
          )
          yield* films.length === 0
            ? store.remove(favoritesPath(person.slug))
            : store.write(
                favoritesPath(person.slug),
                `${JSON.stringify(films, null, 2)}\n`,
              )
          yield* syncFavorites(db, person.slug, films)
          return { person: person.slug, favorites }
        }),
    )
  })
