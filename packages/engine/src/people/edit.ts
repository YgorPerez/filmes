import { shownNames } from '../catalog/title.ts'
import type { SecondTitle } from '../catalog/title.ts'
import { Effect } from 'effect'
import { pinSalt } from '../households/pin-salt.ts'
import { profileApproval } from './profile-approval.ts'
import { dropInvite } from '../social/friend-invite.ts'
import { closeUnownedHouseholds } from '../social/moderation.ts'
import {
  AccountAccess,
  Owner,
  ownSignIn,
  requestToday,
  Run,
} from '../runtime/Run.ts'
import {
  childAgeOn,
  finderSource,
  onlineRating,
  type Person,
  skipQuestion,
  type OpenQuestion,
  type Veto,
  items,
  replaceItem,
  type Seen,
  type Statement,
  type StatementReaction,
  removeItem,
  type Section,
  type SectionItem,
} from './Person.ts'
import {
  asRead,
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
  dateOf,
  invalidUsage,
  openQuestionJson,
  required,
  textOf,
  vetoJson,
  type OpenQuestionJson,
  type VetoJson,
  seenJson,
  sourceOf,
  statementJson,
  statementOf,
  type SeenJson,
  type StatementJson,
  importedStated,
  addVeto,
  vetoOn,
} from './actions.ts'
import {
  checkBirthYear,
  readPeople,
  childAgeOf,
  resolvePerson,
  ownerEmail,
  AVATAR_ID,
} from './people.ts'
import {
  engineError,
  Environment,
  type EngineError,
} from '../runtime/EngineError.ts'
import { DataStore, readAccounts } from '../data/DataStore.ts'
import {
  checkSettings,
  defaultValues,
  foldAdjustments,
  isEmpty,
  offDefault,
  valuesOf,
  type ChoiceSettings,
  type ChoiceValues,
} from '../recommendation/choice-settings.ts'
import { pyReprStr } from '../compat/text.ts'
import { isTagGroup, readTagGroups } from '../recommendation/vetoes.ts'
import { targetLabel } from './facts.ts'
import { readRating } from '../data/yaml.ts'
import {
  type Connection,
  releasesIn,
  Sqlite,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import { watchParts, withoutWatch, type WatchFields } from './watch.ts'
import type { Link } from '../evidence/ruler.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { readConstraints } from '../recommendation/constraints/index.ts'
import { rank, type RecommendedFilm } from '../recommendation/ranking.ts'
import { dropComment } from '../sessions/feedback.ts'
import {
  checkPlaybackProfile,
  sameValue,
  DEFAULT_AUDIO_PROFILE,
  SUBTITLE_APPEARANCE_FIELDS,
  type PlaybackProfile,
} from './audio-profile.ts'
import {
  checkTitleNames,
  DEFAULT_TITLE_NAMES,
  isDefaultNames,
  type TitleNames,
} from '../catalog/title-names.ts'

// Idade da criança [child age] (#1116, map #1070): a Pessoa who is a child keeps the year she was born
// (`birth_year:` in her file), set on her page by who cares for her, and the `child` Restrição turns on by itself
// whenever she is a Presente (`sessions/present-child.ts`).
//
// The year, not the age: an age typed today is wrong next year, and a birth date is more than the Restrição needs.
// Her age is the one she has surely turned by today (this year minus the year she was born, minus one): before her
// birthday she is that age, after it a year more, and the Restrição never opens a rating before the day she reaches
// it. From 18 on she is no child: the Restrição's oldest age is 17. A Dono is no child, so a Dono's file never has
// the year.

export interface ChildBirthYearSetInput extends WrittenBy {
  /** Slug, name or alias. */
  readonly person: string
  /** The year she was born; null takes it out. */
  readonly birthYear: number | null
}

export interface ChildBirthYearResult {
  readonly person: string
  readonly birthYear: number | null
  /** Her age today, as the Restrição reads it; null with no year. */
  readonly age: number | null
  /** The file changed. */
  readonly new: boolean
}

/** Sets the year a child was born, or takes it out: anyone who sees her
 * (#516), as her Como o app escolhe; never on a Dono. The year gives an age of 0 to
 * 17 today. A child's profile that someone else opened does not touch its
 * own: that would open what the year keeps from her (#3671). */
export const childBirthYearSet = (
  input: ChildBirthYearSetInput,
): Effect.Effect<
  ChildBirthYearResult,
  PersonWriteError,
  PersonServices | Run
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const access = yield* AccountAccess
    if (access?.self === person.slug) yield* ownSignIn
    const today = yield* requestToday
    const year = input.birthYear
    if (year !== null) yield* checkBirthYear(year, person, today)
    const result = {
      person: person.slug,
      birthYear: year,
      age: childAgeOn(year ?? undefined, today),
    }
    if ((person.birthYear ?? null) === year) return { ...result, new: false }
    const { birthYear: _before, ...rest } = person
    yield* writePerson(
      input,
      `pessoa nascimento ${person.slug}: ${year ?? 'sem'}`,
      (db) =>
        savePersonAndSync(
          db,
          year === null ? rest : { ...rest, birthYear: year },
        ),
    )
    return { ...result, new: true }
  })

/** Each Pessoa who is a child today, by slug, with her age: what the Nova
 * Sessão and Editar o pedido forms say "por causa de" by (#1116). */
export const childAges = Effect.gen(function* () {
  const ages: Record<string, number> = {}
  for (const person of yield* readPeople) {
    if (person.owner) continue
    const age = yield* childAgeOf(person)
    if (age !== null) ages[person.slug] = age
  }
  return ages as Readonly<Record<string, number>>
})

/** Each Pessoa who is a child today, by slug, with the year she was born:
 * what the forms say her age by ("nasceu em 2017", #1212). */
export const childBirthYears = Effect.gen(function* () {
  const years: Record<string, number> = {}
  for (const person of yield* readPeople) {
    if (person.owner || person.birthYear === undefined) continue
    if ((yield* childAgeOf(person)) !== null)
      years[person.slug] = person.birthYear
  }
  return years as Readonly<Record<string, number>>
})

// A Pessoa's access (#166, map #140): the Google e-mail that makes her a Dono, who logs in to the app and the MCP
// with it. An admin gives it to a Pessoa that exists and takes it away; her taste stays either way. The app looks
// the Dono up on every request (`owners.ts`), so the write itself is what lets her in or keeps her out. One commit
// each, through `DataStore`, as every other Pessoa write (ADR 0005).

export interface GrantAccessInput extends WrittenBy {
  /** Slug, name or alias. */
  readonly person: string
  /** Her Google e-mail; stored in lower case. */
  readonly email: string
}

export interface RevokeAccessInput extends WrittenBy {
  /** Slug, name or alias. */
  readonly person: string
}

export interface AccessResult {
  readonly person: string
  /** The file changed: she was not a Dono yet (grant), or still was
   * (revoke). */
  readonly new: boolean
}

/** Makes the Pessoa a Dono with that e-mail: not admin, as every Dono
 * that is not the first. A Dono already has access: taking it away comes
 * first, so an address never changes behind her back. */
export const grantAccess = (
  input: GrantAccessInput,
): Effect.Effect<AccessResult, PersonWriteError, PersonServices> =>
  writePerson(input, `pessoa dar acesso ${input.person}`, (db) =>
    Effect.gen(function* () {
      yield* ownSignIn
      const person = yield* resolvePerson(input.person)
      if (person.owner)
        return yield* engineError(
          'invalid_usage',
          `${person.slug} já é Dono`,
          'already_owner',
        )
      const email = yield* ownerEmail(input.email, person.slug)
      yield* savePersonAndSync(db, {
        ...person,
        owner: true,
        email,
        admin: false,
      })
      return { person: person.slug, new: true }
    }),
  )

/** Takes the e-mail and the Dono mark away; her next request is refused, and
 * the Casas she was the only Dono of close, and her invite ends.
 * The logged-in Dono never takes her own: she would lock herself out. */
export const revokeAccess = (
  input: RevokeAccessInput,
): Effect.Effect<AccessResult, PersonWriteError, PersonServices> =>
  writePerson(input, `pessoa tirar acesso ${input.person}`, (db) =>
    Effect.gen(function* () {
      yield* ownSignIn
      const person = yield* resolvePerson(input.person)
      if (person.slug === (yield* Owner))
        return yield* engineError(
          'invalid_usage',
          'um Dono não tira o próprio acesso',
          'own_access',
        )
      if (!person.owner && person.email === null && !person.admin)
        return { person: person.slug, new: false }
      yield* savePersonAndSync(db, {
        ...person,
        owner: false,
        email: null,
        admin: false,
      })
      // A Casa that cannot be read never keeps her access.
      yield* closeUnownedHouseholds(person.slug, 'skip')
      yield* dropInvite(person.slug)
      return { person: person.slug, new: true }
    }),
  )

// Como o app escolhe (#1000, map #985): reading and saving a Pessoa's settings, and the merged values of a list's
// Presentes. The rules live in `recommendation/choice-settings.ts`; her values live in her file (`settings:`),
// through the `DataStore`.

/** Her settings as the screen shows them. */
export interface ChoiceSettingsJson {
  readonly person: string
  /** Her name, for the screen of another Pessoa (#1300). */
  readonly name: string
  /** Every value the app uses for her. */
  readonly values: ChoiceValues
  /** Today's numbers of the config, for "padrão" and "Voltar ao padrão". */
  readonly defaults: ChoiceValues
  /** Only her values off the default, as her file keeps them. */
  readonly settings: ChoiceSettings
}

export interface ChoiceSettingsInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

/** Her settings (#1000). */
export const choiceSettings = (
  input: ChoiceSettingsInput,
): Effect.Effect<ChoiceSettingsJson, EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const defaults = defaultValues((yield* Environment).weights)
    // Her old Ajustes count as her elo weights (#1300).
    const settings = foldAdjustments(
      defaults,
      person.settings,
      person.adjustments,
    )
    return {
      person: person.slug,
      name: person.name,
      values: valuesOf(defaults, settings),
      defaults,
      settings,
    }
  })

export interface ChoiceSettingsSetInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The whole of her settings: what it leaves out goes back to the
   * default, and `{}` is "Voltar ao padrão". A value equal to the default
   * is not kept, so it follows the config. */
  readonly settings: unknown
}

/** Her file with `settings`; none when it says nothing. Her old Ajustes
 * are in it already (#1300). */
const withSettings = (person: Person, settings: ChoiceSettings): Person => {
  const { settings: _before, ...rest } = person
  const folded = { ...rest, adjustments: [] }
  return isEmpty(settings) ? folded : { ...folded, settings }
}

/** Saves her settings (#1000): anyone who sees her. The elo weights take
 * the place of the old Ajuste (#1300). */
export const choiceSettingsSet = (
  input: ChoiceSettingsSetInput,
): Effect.Effect<
  ChoiceSettingsJson & { readonly new: boolean },
  PersonWriteError,
  PersonServices
> =>
  Effect.gen(function* () {
    const checked = checkSettings(input.settings)
    if (typeof checked === 'string')
      return yield* engineError('invalid_usage', checked)
    const person = yield* resolvePerson(input.person)
    const defaults = defaultValues((yield* Environment).weights)
    const settings = offDefault(valuesOf(defaults, checked), defaults)
    const before = foldAdjustments(
      defaults,
      person.settings,
      person.adjustments,
    )
    const result = {
      person: person.slug,
      name: person.name,
      values: valuesOf(defaults, settings),
      defaults,
      settings,
    }
    if (
      JSON.stringify(before) === JSON.stringify(settings) &&
      person.adjustments.length === 0
    )
      return { ...result, new: false }
    yield* writePerson(
      input,
      `pessoa como escolhe ${person.slug}: ${isEmpty(settings) ? 'padrão' : JSON.stringify(settings)}`,
      (db) => savePersonAndSync(db, withSettings(person, settings)),
    )
    return { ...result, new: true }
  })

/** Her Finder TV playback preferences, in the shape consumed by the TV API. */
export interface PlaybackProfileJson {
  readonly protected?: boolean
  readonly person: string
  readonly name: string
  readonly profile: PlaybackProfile
  /** Her Avatar's id (#1951); absent while she keeps her initial. */
  readonly avatar?: string
  /** The names of a title she chose to read (#4187); absent without a choice. */
  readonly titleNames?: TitleNames
}

export interface PlaybackProfileInput {
  readonly person: string
}

export interface PlaybackProfileSetInput extends WrittenBy {
  readonly person: string
  readonly profile: unknown
}

/** Reads a Pessoa's full profile, including defaults for unset values. */
export const audioProfile = (
  input: PlaybackProfileInput,
): Effect.Effect<PlaybackProfileJson, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const hasPin = yield* readAccounts(
      (db) => pinSalt(db, person.slug) !== null,
    )
    return {
      person: person.slug,
      name: person.name,
      ...(hasPin && { protected: true }),
      profile: person.audioProfile ?? DEFAULT_AUDIO_PROFILE,
      ...(person.titleNames && { titleNames: person.titleNames }),
      ...(person.avatar !== undefined && { avatar: person.avatar }),
    }
  })

export interface AvatarSetInput extends WrittenBy {
  readonly person: string
  /** The gallery's id (`fox`, `anime/amber`), or null for her initial. */
  readonly avatar: string | null
}

/** Chooses her Avatar under Perfil (#1951), or gives her initial back with
 * null. The engine checks the id's shape; the gallery knows which exist. */
export const avatarSet = (
  input: AvatarSetInput,
): Effect.Effect<
  {
    readonly person: string
    readonly avatar: string | null
    readonly new: boolean
  },
  PersonWriteError,
  PersonServices
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const avatar = input.avatar
    if (
      avatar !== null &&
      (typeof avatar !== 'string' || !AVATAR_ID.test(avatar))
    )
      return yield* engineError(
        'invalid_usage',
        `avatar desconhecido: ${String(avatar)}`,
      )
    const result = { person: person.slug, avatar }
    if ((person.avatar ?? null) === avatar) return { ...result, new: false }
    yield* writePerson(input, `pessoa avatar ${person.slug}`, (db) =>
      Effect.gen(function* () {
        yield* yield* profileApproval
        yield* savePersonAndSync(db, { ...person, avatar: avatar ?? undefined })
      }),
    )
    return { ...result, new: true }
  })

export const setSkipFiller = (
  input: WrittenBy & { person: string; show: string; skip: boolean },
) =>
  writePerson(input, `filler ${input.person}: ${input.show}`, (maybeDb) =>
    Effect.gen(function* () {
      const db = yield* required(maybeDb)
      if (!db.filler[input.show])
        return yield* invalidUsage('série sem classificação de filler')
      const person = yield* resolvePerson(input.person)
      const profile = person.audioProfile ?? DEFAULT_AUDIO_PROFILE
      const shows = new Set(profile.skipFiller)
      if (shows.has(input.show) === input.skip) return false
      if (input.skip) shows.add(input.show)
      else shows.delete(input.show)
      yield* yield* profileApproval
      yield* savePersonAndSync(db, {
        ...person,
        audioProfile: { ...profile, skipFiller: [...shows] },
      })
      return true
    }),
  )

/** Saves the complete audio and subtitle profile for a Pessoa (#1811). */
export const audioProfileSet = (
  input: PlaybackProfileSetInput,
): Effect.Effect<
  PlaybackProfileJson & { readonly new: boolean },
  PersonWriteError,
  PersonServices
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const before = person.audioProfile ?? DEFAULT_AUDIO_PROFILE
    const checked = checkPlaybackProfile(input.profile, before)
    if (typeof checked === 'string')
      return yield* engineError('invalid_usage', checked)
    // A switch that is off may be in one of them only.
    const changed = Object.keys({ ...before, ...checked }).some(
      (field) =>
        !sameValue(
          checked[field as keyof PlaybackProfile],
          before[field as keyof PlaybackProfile],
        ),
    )
    const result = { person: person.slug, name: person.name, profile: checked }
    if (!changed) return { ...result, new: false }
    // The file keeps only what is off the default (`encodePerson`).
    yield* writePerson(
      input,
      `pessoa perfil de reprodução ${person.slug}`,
      (db) =>
        Effect.gen(function* () {
          yield* yield* profileApproval
          yield* savePersonAndSync(db, { ...person, audioProfile: checked })
        }),
    )
    return { ...result, new: true }
  })

export interface TitleNamesJson {
  readonly person: string
  /** The names of a title she reads; the default without a choice. */
  readonly titleNames: TitleNames
}

/** The names of a title a Pessoa reads (#4187). */
export const titleNames = (input: {
  readonly person: string
}): Effect.Effect<TitleNamesJson, EngineError, DataStore> =>
  Effect.map(resolvePerson(input.person), (person) => ({
    person: person.slug,
    titleNames: person.titleNames ?? DEFAULT_TITLE_NAMES,
  }))

export interface TitleNamesSetInput extends WrittenBy {
  readonly person: string
  /** The main and the second name (`TitleNames`). */
  readonly titleNames: unknown
}

/** Chooses the names of a title a Pessoa reads (#4187). The file keeps only a
 * pair that is not the default. */
export const titleNamesSet = (
  input: TitleNamesSetInput,
): Effect.Effect<
  TitleNamesJson & { readonly new: boolean },
  PersonWriteError,
  PersonServices
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const names = checkTitleNames(input.titleNames)
    if (typeof names === 'string')
      return yield* engineError('invalid_usage', names)
    const before = person.titleNames ?? DEFAULT_TITLE_NAMES
    const result = { person: person.slug, titleNames: names }
    if (before.main === names.main && before.second === names.second)
      return { ...result, new: false }
    yield* writePerson(input, `pessoa nomes de título ${person.slug}`, (db) =>
      Effect.gen(function* () {
        yield* yield* profileApproval
        yield* savePersonAndSync(db, {
          ...person,
          titleNames: isDefaultNames(names) ? undefined : names,
        })
      }),
    )
    return { ...result, new: true }
  })

export interface SubtitleAppearanceSetInput extends WrittenBy {
  readonly person: string
  /** Some of the Aparência da legenda; what is left out stays. */
  readonly appearance: Record<string, unknown>
}

/** Saves the Aparência da legenda the player's editor chose (#2045): only
 * those fields, over the rest of her profile. Another field is refused. */
export const subtitleAppearanceSet = (
  input: SubtitleAppearanceSetInput,
): Effect.Effect<
  PlaybackProfileJson & { readonly new: boolean },
  PersonWriteError,
  PersonServices
> =>
  Effect.gen(function* () {
    const fields: readonly string[] = SUBTITLE_APPEARANCE_FIELDS
    const other = Object.keys(input.appearance).find(
      (key) => !fields.includes(key),
    )
    if (other !== undefined)
      return yield* engineError(
        'invalid_usage',
        `${other} não é da aparência da legenda`,
      )
    const person = yield* resolvePerson(input.person)
    const before = person.audioProfile ?? DEFAULT_AUDIO_PROFILE
    return yield* audioProfileSet({
      ...input,
      profile: { ...before, ...input.appearance },
    })
  })

// The `pessoa` actions on what a Pessoa never wants (`filmes/comandos/pessoa.py`): `vetar`, `pular` and
// `perguntas`. How much an elo weighs for her is Como o app escolhe (#1300, `choice-settings.ts`). Writes go
// through `writePerson` (see `actions.ts`).

/** The tag group's label; a key that is not a group is `unknown_target`
 * (`_rotulo_do_grupo`). The message names the English file and keys the
 * engine reads, where Python named its Portuguese file and keys. */
export const tagGroupLabel = (
  key: string,
): Effect.Effect<string, EngineError, Environment> =>
  Effect.flatMap(readTagGroups, (groups) => {
    const group = groups.get(key)
    if (group === undefined || !isTagGroup(key)) {
      const keys = [...groups.keys()].join(', ') || 'nenhum'
      return Effect.fail(
        engineError(
          'unknown_target',
          `'${key}' não é um grupo de config/tag_vetoes.toml (há: ${keys})`,
        ),
      )
    }
    return Effect.succeed(group.label)
  })

// --- vetar -------------------------------------------------------------------

export interface VetoInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The Veto as it was said: "nunca vê terror". */
  readonly text: string
  /** A film (tt...), an entity (Q...) or, with `group`, a tag group's key. */
  readonly target: string
  /** The target is a tag group of `tag_vetoes.toml` (`silly_comedy`). */
  readonly group?: boolean
  /** YYYY-MM-DD; today by default. */
  readonly date?: string
}

export interface VetoResult {
  readonly person: string
  readonly veto: VetoJson
  readonly new: boolean
}

/** Records a Veto: the Pessoa never sees films of the target (`pessoa
 * vetar`). One Veto per target: the same target again keeps the first. */
export const personVeto = (
  input: VetoInput,
): Effect.Effect<VetoResult, PersonWriteError, PersonServices> =>
  writePerson(input, `pessoa vetar ${input.person}: ${input.target}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const label = input.group
        ? yield* tagGroupLabel(input.target)
        : yield* targetLabel(yield* required(db), input.target)
      const veto: Veto = {
        text: yield* textOf(input.text),
        target: input.target,
        label,
        date: yield* dateOf(input.date),
      }
      const { person: updated, added } = yield* addVeto(db, person, veto)
      if (added) yield* savePersonAndSync(db, updated)
      const kept = added
        ? veto
        : ((yield* vetoOn(db, person, input.target)) ?? veto)
      return {
        person: person.slug,
        veto: yield* asRead(db, vetoJson(person.slug, kept)),
        new: added,
      }
    }),
  )

// --- pular -------------------------------------------------------------------

export interface SkipInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The question as it was asked. */
  readonly text: string
  /** Its subject: a Catalog entity (Q...) or, with `group`, a tag group's
   * key. */
  readonly subject?: string
  readonly group?: boolean
  /** YYYY-MM-DD; today by default. */
  readonly date?: string
}

export interface SkipResult {
  readonly person: string
  readonly openQuestion: OpenQuestionJson
  /** Skipped for the second time: it left the list. */
  readonly dropped: boolean
}

/** Keeps a taste question the Pessoa skipped; skipped again, it leaves
 * (`pessoa pular`). */
export const personSkip = (
  input: SkipInput,
): Effect.Effect<SkipResult, PersonWriteError, PersonServices> =>
  writePerson(input, `pessoa pular ${input.person}: ${input.text}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const subject = input.subject || null
      let label: string | null = null
      if (input.group && input.subject)
        label = yield* tagGroupLabel(input.subject)
      else if (input.subject) {
        if (input.subject.startsWith('tt'))
          return yield* invalidUsage(
            `o assunto é uma entidade (Q...) ou um grupo, não um filme: ${pyReprStr(input.subject)}`,
          )
        label = yield* targetLabel(yield* required(db), input.subject)
      }
      const asked: OpenQuestion = {
        text: yield* textOf(input.text),
        date: yield* dateOf(input.date),
        skips: 1,
        subject,
        label,
      }
      const skipped = skipQuestion(person, asked)
      yield* savePersonAndSync(db, skipped.person)
      return {
        person: person.slug,
        openQuestion: openQuestionJson(person.slug, skipped.question),
        dropped: skipped.dropped,
      }
    }),
  )

// --- perguntas ---------------------------------------------------------------

export interface QuestionsResult {
  readonly person: string
  readonly openQuestions: readonly OpenQuestionJson[]
}

/** The taste questions the Pessoa skipped that are still open (`pessoa
 * perguntas`). */
export const personQuestions = (
  name: string,
): Effect.Effect<QuestionsResult, EngineError, Environment | DataStore> =>
  Effect.map(resolvePerson(name), (person) => ({
    person: person.slug,
    openQuestions: person.openQuestions.map((q) =>
      openQuestionJson(person.slug, q),
    ),
  }))

// `person edit` (#330): corrects a Declarado, a Relato, a Veto or a Já visto of the Pessoa's file in place, found
// by the fato_id `pessoa ver` shows or by its target when only one item has it. The item keeps its date and its
// line; it gets `editado <today>`, which the fato_id leaves out, so the fato_id changes only with what the item
// says.
//
// A Já visto given in the app is a watch of the Histórico (#1742): the edit also changes its day, "o que achou" (`text`),
// spoiler, "só eu" and "já tinha visto", none of which is in the fato_id.
//
// Only what came by a form is in her file: an imported item or a Feedback comment is not found, as in `pessoa
// remover`, and cannot be edited.

/** What `person edit` corrects, by its option. */
export const EDITABLE = ['stated', 'report', 'veto', 'seen'] as const
export type Editable = (typeof EDITABLE)[number]

/** The option's Portuguese word, as the messages say it. */
const WORDS: Readonly<Record<Editable, string>> = {
  stated: 'declarado',
  report: 'relato',
  veto: 'veto',
  seen: 'visto',
}

export interface EditInput extends WrittenBy, Omit<WatchFields, 'text'> {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly kind: Editable
  /** The fato_id, or the target (tt..., Q..., a group) if only one item of
   * the kind has it. */
  readonly id: string
  /** A field left out keeps what the item has; null clears it. A Já visto's is "o que achou" (#1742). */
  readonly text?: string | null
  /** A Declarado's, a Relato's or a Veto's: a film (tt...), an entity
   * (Q...) or, for a Veto, a tag group's key. A Já visto keeps its film. */
  readonly target?: string | null
  /** A Declarado's or a Relato's. */
  readonly reaction?: StatementReaction | null
  /** A Declarado's, a Relato's or a Já visto's. */
  readonly source?: string
  /** A Já visto's Nota: 0,5 to 5, or 1 to 10 written "8/10". */
  readonly rating?: string | null
}

export type EditedJson = StatementJson | VetoJson | SeenJson

export interface EditResult {
  readonly person: string
  readonly kind: Editable
  /** The item as it is now. */
  readonly edited: EditedJson
  /** The file changed: false when the edit said what the item said. */
  readonly changed: boolean
}

/** Every field but `edited` the same. */
const sameContent = <A extends object>(a: A, b: A): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  keys.delete('edited')
  return [...keys].every(
    (key) =>
      (a as Record<string, unknown>)[key] ===
      (b as Record<string, unknown>)[key],
  )
}

/** An item of her file, its JSON, its fato_id and how to build the edit. */
interface Entry<A> {
  readonly item: A
  readonly json: EditedJson
}

const notFound = (person: Person, kind: Editable, id: string) =>
  engineError(
    `unknown_${kind}`,
    `${person.slug} não tem ${WORDS[kind]} com fato_id ou alvo ${pyReprStr(id)} no arquivo; ` +
      'o que veio de um import ou do Feedback não se edita aqui',
  )

/** The one entry the id names: its fato_id, else its target. */
const pick = <A>(
  person: Person,
  kind: Editable,
  id: string,
  entries: readonly Entry<A>[],
  targetOf: (item: A) => string | null,
  { same }: OtherReleases,
) => {
  let found = entries.filter((e) => e.json.factId === id)
  if (found.length === 0)
    found = entries.filter((e) => same(targetOf(e.item), id))
  const [first] = found
  if (first === undefined) return Effect.fail(notFound(person, kind, id))
  if (found.length > 1)
    return Effect.fail(
      engineError(
        `ambiguous_${kind}`,
        `mais de um ${WORDS[kind]} de ${person.slug} tem o alvo ${id}; ` +
          `escolha pelo fato_id: ${found.map((f) => f.json.factId).join(', ')}`,
      ),
    )
  return Effect.succeed(first)
}

const duplicate = (person: Person, kind: Editable) =>
  engineError(
    'invalid_usage',
    `${person.slug} já tem um ${WORDS[kind]} igual a este depois da edição`,
    'duplicate_item',
  )

/** A Veto's target label: a tag group's, or the Catalog's. */
const vetoLabel = (db: Connection | null, target: string) =>
  /^(?:tt|Q)\d/.test(target)
    ? Effect.flatMap(required(db), (connection) =>
        targetLabel(connection, target),
      )
    : tagGroupLabel(target)

/** The edit of a Declarado or a Relato. */
const editStatement = (
  person: Person,
  input: EditInput,
  db: Connection | null,
  today: string,
) =>
  Effect.gen(function* () {
    const table = input.kind === 'stated' ? 'declarados' : 'relatos'
    const section = input.kind === 'stated' ? 'stated' : 'reports'
    const list = yield* items(person, section)
    const json = (s: Statement) => statementJson(table, person.slug, s)
    const entries = list.map((item) => ({ item, json: json(item) }))
    const { item } = yield* pick(
      person,
      input.kind,
      input.id,
      entries,
      (s) => s.target,
      releasesIn(db),
    )
    const asked =
      input.target === undefined ? item.target : input.target || null
    // The entry shown of the film it is about is no other film (#3377).
    const target = releasesIn(db).same(asked, item.target) ? item.target : asked
    const reaction =
      input.reaction === undefined
        ? target === null
          ? null
          : item.reaction
        : input.reaction
    const built = yield* statementOf(
      {
        person: person.slug,
        text: input.text ?? item.text,
        ...(target === null ? {} : { target }),
        ...(reaction === null ? {} : { reaction }),
        // The target decides it again only when it changed.
        ...(target === item.target ? { specific: item.specific } : {}),
        source: input.source ?? item.source,
        date: item.date,
      },
      item.source,
      db,
    )
    const next: Statement = { ...built, edited: today }
    if (sameContent(next, item))
      return { json: json(item), changed: false, person }
    const id = json(next).factId
    if (entries.some((e) => e.item !== item && e.json.factId === id))
      return yield* duplicate(person, input.kind)
    return {
      json: json(next),
      changed: true,
      person: yield* replaceItem(person, section, item, next),
    }
  })

/** The Veto the id names: its fato_id or its target, else the first on the same work (#3377). */
const pickVeto = (
  person: Person,
  id: string,
  releases: OtherReleases,
): Effect.Effect<Veto, EngineError> => {
  const entries = person.vetoes.map((item) => ({
    item,
    json: vetoJson(person.slug, item),
  }))
  const exact = entries.filter(
    ({ item, json }) => json.factId === id || item.target === id,
  )
  const found =
    exact.length > 0
      ? exact
      : entries.filter(({ item }) => releases.same(item.target, id)).slice(0, 1)
  return Effect.map(
    pick(person, 'veto', id, found, (v) => v.target, releases),
    ({ item }) => item,
  )
}

/** The edit of a Veto, on every id of the work she has it under. */
const editVeto = (
  person: Person,
  input: EditInput,
  db: Connection | null,
  today: string,
) =>
  Effect.gen(function* () {
    const releases = releasesIn(db)
    const item = yield* pickVeto(person, input.id, releases)
    const text = input.text == null ? undefined : yield* textOf(input.text)
    const moved =
      input.target != null && !releases.same(input.target, item.target)
        ? { target: input.target, label: yield* vetoLabel(db, input.target) }
        : undefined
    const nextOf = (veto: Veto): Veto => {
      const next = {
        ...veto,
        ...moved,
        text: text ?? veto.text,
        edited: today,
      }
      return sameContent(next, veto) ? veto : next
    }
    const next = nextOf(item)
    const json = vetoJson(person.slug, next)
    // One Veto per work.
    if (
      moved !== undefined &&
      person.vetoes.some((v) => releases.same(v.target, moved.target))
    )
      return yield* duplicate(person, 'veto')
    const vetoes = person.vetoes.flatMap((v) => {
      if (!releases.same(v.target, item.target)) return [v]
      return moved === undefined || v === item ? [nextOf(v)] : []
    })
    return {
      json,
      changed: vetoes.some((v) => !person.vetoes.includes(v)),
      person: { ...person, vetoes },
    }
  })

/** The edit of a Já visto: its Nota and its Fonte; the film stays. */
const editSeen = (
  person: Person,
  input: EditInput,
  db: Connection | null,
  today: string,
) =>
  Effect.gen(function* () {
    const list = yield* items(person, 'seen')
    const entries = list.map((item) => ({
      item,
      json: seenJson(person.slug, item),
    }))
    const target = (s: Seen) => s.target
    const { item } = yield* pick(
      person,
      'seen',
      input.id,
      entries,
      target,
      releasesIn(db),
    )
    if (input.target != null && !releasesIn(db).same(input.target, item.target))
      return yield* engineError(
        'invalid_usage',
        'o filme de um Já visto não muda: tire este e acrescente o outro',
      )
    let rating = item.rating
    if (input.rating !== undefined)
      rating =
        input.rating === null ? null : (yield* readRating(input.rating)).rating
    const { pairwise: _pairwise, edited: _edited, ...rest } = withoutWatch(item)
    const next: Seen = {
      ...rest,
      ...(yield* watchParts(item, input, today)),
      source:
        input.source === undefined
          ? item.source
          : yield* sourceOf(input.source),
      rating,
      // A Nota given here is no longer the pairwise answer's.
      ...(item.pairwise === true && rating === item.rating
        ? { pairwise: true }
        : {}),
      edited: today,
    }
    if (sameContent(next, item))
      return { json: seenJson(person.slug, item), changed: false, person }
    const json = seenJson(person.slug, next)
    if (entries.some((e) => e.item !== item && e.json.factId === json.factId))
      return yield* duplicate(person, 'seen')
    let updated = yield* replaceItem(person, 'seen', item, next)
    if (next.source === finderSource && next.watched && rating !== item.rating)
      updated = yield* onlineRating(updated, next.target + ':' + next.watched)
    return { json, changed: true, person: updated }
  })

const edit = (
  person: Person,
  input: EditInput,
  db: Connection | null,
  today: string,
): Effect.Effect<
  { json: EditedJson; changed: boolean; person: Person },
  PersonWriteError,
  PersonServices
> => {
  switch (input.kind) {
    case 'stated':
    case 'report':
      return editStatement(person, input, db, today)
    case 'veto':
      return editVeto(person, input, db, today)
    case 'seen':
      return editSeen(person, input, db, today)
  }
}

/** Corrects the item in her file and the database (`person edit`). An
 * edit that says what the item said writes nothing. */
export const personEdit = (
  input: EditInput,
): Effect.Effect<EditResult, PersonWriteError, PersonServices> =>
  writePerson(
    input,
    `pessoa editar ${input.person}: ${WORDS[input.kind]} ${input.id}`,
    (db) =>
      Effect.gen(function* () {
        const person = yield* resolvePerson(input.person)
        const { today } = yield* Run
        const done = yield* edit(person, input, db, today)
        if (done.changed) yield* savePersonAndSync(db, done.person)
        return {
          person: person.slug,
          kind: input.kind,
          edited: yield* asRead(db, done.json),
          changed: done.changed,
        }
      }),
  )

// The preview of an elo weight (#544, #1300): before a weight of Como o app escolhe is saved, the Pessoa's solo top
// list now and with the new weight, so she sees what it moves. Nothing is written; the override lives only in the
// round.

export interface LinkWeightPreviewInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly link: Link
  /** The weight she is about to choose. */
  readonly weight: number
  /** How long each list is; `PREVIEW_SIZE` by default. */
  readonly count?: number
}

/** Her solo top 10, the lists the screen shows. */
export const PREVIEW_SIZE = 10

/** A film of one of the two lists. `change` is `out` on a film of `now`
 * that is not in `after`, `in` on a film of `after` not in `now`. */
export interface LinkWeightPreviewFilm extends SecondTitle {
  readonly position: number
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly change: 'in' | 'out' | null
}

export interface LinkWeightPreview {
  readonly person: string
  readonly link: Link
  /** Her saved weight for the elo (the default when she set none). */
  readonly from: number
  readonly weight: number
  /** Her solo top `count`, as it is. */
  readonly now: ReadonlyArray<LinkWeightPreviewFilm>
  /** The same, with the new weight. */
  readonly after: ReadonlyArray<LinkWeightPreviewFilm>
}

const marked = (
  films: ReadonlyArray<RecommendedFilm>,
  other: ReadonlyArray<RecommendedFilm>,
  change: 'in' | 'out',
): LinkWeightPreviewFilm[] => {
  const ids = new Set(other.map((f) => f.id))
  return films.map((f) => ({
    position: f.position,
    id: f.id,
    ...shownNames(f),
    year: f.year,
    change: ids.has(f.id) ? null : change,
  }))
}

/** Her solo Recomendação with and without the new weight, without saving
 * it. The Regra and the elo weight's rule are the usual ones. */
export const previewLinkWeight = (
  input: LinkWeightPreviewInput,
): Effect.Effect<
  LinkWeightPreview,
  EngineError | SqliteError,
  EngineServices | Run | DataStore
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const defaults = defaultValues((yield* Environment).weights)
    const from =
      valuesOf(
        defaults,
        foldAdjustments(defaults, person.settings, person.adjustments),
      ).links[input.link] ?? 0
    const options = {
      attendees: [person.slug],
      count: input.count ?? PREVIEW_SIZE,
      // What a Sessão of hers would show: the films she saw stay out (#996).
      constraints: yield* readConstraints({ unseen: true }),
    }
    const [now, after] = yield* (yield* Sqlite).read((db) =>
      Effect.all([
        rank(db, options),
        rank(db, {
          ...options,
          linkWeight: {
            person: person.slug,
            link: input.link,
            weight: input.weight,
          },
        }),
      ]),
    )
    return {
      person: person.slug,
      link: input.link,
      from,
      weight: input.weight,
      now: marked(now.films, after.films, 'out'),
      after: marked(after.films, now.films, 'in'),
    }
  })

// `pessoa remover` (`filmes/comandos/pessoa.py`): takes a Declarado, a Relato, a Veto, a Já visto or an answered
// open question out of the Pessoa's file and the database, found by the fato_id `pessoa ver` shows or by its target
// when only one item has it.
//
// A Declarado can also be a Feedback comment, which lives in a Session's file: removing it takes the comment out of
// that Session's reaction (`dropComment`), in the same write.

/** What `pessoa remover` removes, by its option. */
export const REMOVABLE = [
  'stated',
  'report',
  'veto',
  'seen',
  'open_question',
] as const
export type Removable = (typeof REMOVABLE)[number]

/** The option's Portuguese word, as the messages say it. */
const RemoveWORDS: Readonly<Record<Removable, string>> = {
  stated: 'declarado',
  report: 'relato',
  veto: 'veto',
  seen: 'visto',
  open_question: 'pergunta',
}

export type RemovedJson = StatementJson | VetoJson | SeenJson | OpenQuestionJson

export interface RemoveInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly kind: Removable
  /** The fato_id, or the target (tt..., Q..., a group) if only one item of
   * the kind has it. */
  readonly id: string
}

export interface RemoveResult {
  readonly person: string
  readonly kind: Removable
  readonly removed: RemovedJson
}

/** An item of her file, with how to take it out, or a Feedback comment
 * (`_Comentario`). */
type Found =
  | {
      readonly from: 'file'
      readonly json: RemovedJson
      readonly remove: Effect.Effect<Person, EngineError>
    }
  | {
      readonly from: 'feedback'
      readonly json: StatementJson
      readonly db: Connection
      readonly session: string
    }

/** The target an item is found by (`_alvo_de`). */
const targetOf = (json: RemovedJson): string | null => {
  if ('target' in json) return json.target
  if ('film' in json) return json.film
  return json.subject
}

const inSection = <S extends Section>(
  person: Person,
  section: S,
  toJson: (item: SectionItem<S>) => RemovedJson,
): Effect.Effect<Found[], EngineError> =>
  Effect.map(items(person, section), (list) =>
    list.map((item) => ({
      from: 'file',
      json: toJson(item),
      remove: removeItem(person, section, item),
    })),
  )

/** The items of the kind in her file, with their JSON as `pessoa ver`
 * shows them. */
const fileItems = (person: Person, kind: Removable) => {
  const slug = person.slug
  switch (kind) {
    case 'stated':
      return inSection(person, 'stated', (s) =>
        statementJson('declarados', slug, s),
      )
    case 'report':
      return inSection(person, 'reports', (s) =>
        statementJson('relatos', slug, s),
      )
    case 'veto':
      return inSection(person, 'vetoes', (v) => vetoJson(slug, v))
    case 'seen':
      return inSection(person, 'seen', (s) => seenJson(slug, s))
    case 'open_question':
      return inSection(person, 'open_questions', (q) =>
        openQuestionJson(slug, q),
      )
  }
}

/** Her Feedback comments (`_comentarios_do_feedback`); none without a
 * database. */
const feedbackComments = (db: Connection | null, slug: string) =>
  Effect.gen(function* () {
    if (db === null) return []
    const rows = yield* db.all(
      'SELECT fato_id, sessao FROM declarados WHERE pessoa = ? AND sessao IS NOT NULL',
      slug,
    )
    const sessions = new Map(
      rows.map((row) => [String(row.fato_id), String(row.sessao)]),
    )
    return (yield* importedStated(db, slug)).flatMap((json): Found[] => {
      const session = sessions.get(json.factId)
      return session === undefined
        ? []
        : [{ from: 'feedback', json, db, session }]
    })
  })

const removeNotFound = (person: Person, kind: Removable, id: string) => {
  const word = RemoveWORDS[kind]
  const message = `${person.slug} não tem ${word} com fato_id ou alvo ${pyReprStr(id)} no arquivo`
  return kind === 'stated' && id.startsWith('letterboxd:')
    ? `${message}; ele veio de um import: tire o import com \`importar --remover\``
    : message
}

/** Takes the item out of her file and the database (`pessoa remover`). */
export const personRemove = (
  input: RemoveInput,
): Effect.Effect<RemoveResult, PersonWriteError, PersonServices> =>
  writePerson(
    input,
    `pessoa remover ${input.person}: ${RemoveWORDS[input.kind]} ${input.id}`,
    (db) =>
      Effect.gen(function* () {
        const person = yield* resolvePerson(input.person)
        const { kind, id } = input
        const all = [
          ...(yield* fileItems(person, kind)),
          ...(kind === 'stated'
            ? yield* feedbackComments(db, person.slug)
            : []),
        ]
        let found = all.filter((f) => f.json.factId === id)
        if (found.length === 0)
          found = all.filter((f) => releasesIn(db).same(targetOf(f.json), id))
        const [first] = found
        if (first === undefined)
          return yield* engineError(
            `unknown_${kind}`,
            removeNotFound(person, kind, id),
          )
        // A Veto kept under both ids of its work (#3377) goes whole.
        if (kind === 'veto') {
          const { same } = releasesIn(db)
          const vetoed = targetOf(first.json)
          yield* savePersonAndSync(db, {
            ...person,
            vetoes: person.vetoes.filter((v) => !same(v.target, vetoed)),
          })
          return {
            person: person.slug,
            kind,
            removed: yield* asRead(db, first.json),
          }
        }
        if (found.length > 1)
          return yield* engineError(
            `ambiguous_${kind}`,
            `mais de um ${RemoveWORDS[kind]} de ${person.slug} tem o alvo ${id}; ` +
              `escolha pelo fato_id: ${found.map((f) => f.json.factId).join(', ')}`,
          )
        if (first.from === 'feedback')
          yield* dropComment(first.db, first.session, person.slug)
        else yield* savePersonAndSync(db, yield* first.remove)
        return {
          person: person.slug,
          kind,
          removed: yield* asRead(db, first.json),
        }
      }),
  )
