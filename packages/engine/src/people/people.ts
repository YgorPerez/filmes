// The Pessoas of filmes-dados: one file `people/<slug>.md` each
// (`filmes/dados/pessoas.py`). Read them all, find one by slug, name or
// alias, create one, and write one back.
//
// Every message is the Python engine's, word for word (a key is named as the Portuguese file had it). Two point at
// something else in an English file: the link and level hints list the
// English values, and a body line names `people/<slug>.md`.

import { basename, isAbsolute, relative, sep } from 'node:path'
import { Effect } from 'effect'
import { pyInt } from '../compat/fact-id.ts'
import { isIsoDate } from '../compat/parse.ts'
import { casefold, personSlug, pyStrip } from '../compat/text.ts'
import { keptBeforeSignUp, readAccounts } from '../data/accounts.ts'
import { DataStore } from '../data/DataStore.ts'
import { parseMarkdown, readMarkdown, writeMarkdown } from '../data/markdown.ts'
import {
  isMapping,
  isPyInt,
  isSequence,
  pyIterate,
  pyReprValue,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  checkSettings,
  defaultValues,
  encodeSettings,
  foldAdjustments,
  isEmpty,
  type ChoiceSettings,
} from '../recommendation/choice-settings.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { Owner } from '../runtime/Owner.ts'
import type { Weights } from '../runtime/Weights.ts'
import {
  LEVELS,
  LINKS,
  sameQuestion,
  SETUP_STEPS,
  type SetupStep,
  SKIPS_TO_DROP,
  CHILD_AGE_MAX,
  type Adjustment,
  type OpenQuestion,
  type Person,
  type Profile,
  type Veto,
} from './Person.ts'
import { existingUsers } from './visibility.ts'
import { decodeWatchlist, encodeWatchlist } from './watchlist.ts'
import {
  decodeTraktEdits,
  encodeTraktEdits,
  type TraktEdit,
} from './trakt-edits.ts'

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

/** The Perfil is public unless `profile.public` is `false` (#591); her
 * Histórico shows unless `profile.show_history` is `false` (#1743). The
 * switch was `show_watched` (#1677), for her watched marks: a file that
 * still has it turned off keeps her Histórico hidden. */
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

/** Her `trakt_edits:` (#1745); nothing when she has none. */
const decodeTraktEditsOf = (
  file: string,
  list: readonly YamlValue[],
): Effect.Effect<{ traktEdits?: TraktEdit[] }, EngineError> =>
  Effect.map(decodeTraktEdits(file, list), (edits) =>
    edits.length === 0 ? {} : { traktEdits: edits },
  )

/** Her `hidden_sessions:` (map #1740); nothing when she has none. */
const decodeHiddenSessions = (
  list: readonly YamlValue[],
): { hiddenSessions?: string[] } =>
  list.length === 0 ? {} : { hiddenSessions: list.map(pyStrValue) }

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
    const vetoes: Veto[] = []
    for (const item of listOf(frontmatter, 'vetoes'))
      vetoes.push(yield* decodeVeto(file, item))
    return {
      slug: basename(file, '.md'),
      name: pyStrValue(name),
      aliases: listOf(frontmatter, 'aliases').map(pyStrValue),
      owner: pyTruthy(frontmatter.get('owner')),
      email: email === undefined || email === null ? null : pyStrValue(email),
      admin: pyTruthy(frontmatter.get('admin')),
      vetoes,
      adjustments: yield* decodeAdjustments(
        file,
        listOf(frontmatter, 'adjustments'),
      ),
      openQuestions: yield* decodeOpenQuestions(
        file,
        listOf(frontmatter, 'open_questions'),
      ),
      imports: listOf(frontmatter, 'imports'),
      skippedSetup: yield* decodeSkippedSetup(
        file,
        listOf(frontmatter, 'skipped_setup'),
      ),
      watchlist: yield* decodeWatchlist(file, listOf(frontmatter, 'watchlist')),
      profile: decodeProfile(frontmatter.get('profile')),
      ...(yield* decodeSettings(file, frontmatter.get('settings'))),
      ...(yield* decodeBirthYear(file, frontmatter.get('birth_year'))),
      ...(yield* decodeSwipeTutorial(file, frontmatter.get('swipe_tutorial'))),
      ...(yield* decodeTraktEditsOf(file, listOf(frontmatter, 'trakt_edits'))),
      ...decodeHiddenSessions(listOf(frontmatter, 'hidden_sessions')),
      body,
    }
  })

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

function encodeQuestion(q: Person['openQuestions'][number]) {
  const item = new Map<string, YamlValue>([['text', q.text]])
  if (q.subject) {
    item.set('subject', q.subject)
    item.set('label', q.label)
  }
  item.set('date', q.date)
  item.set('skips', pyInt(q.skips))
  return item
}

/** The frontmatter `pessoas.salvar` writes, in its order. */
export const encodePerson = (person: Person): YamlMapping => {
  const front = new Map<string, YamlValue>([
    ['name', person.name],
    ['aliases', [...person.aliases]],
  ])
  if (person.owner) front.set('owner', true)
  if (person.email !== null) front.set('email', person.email)
  if (person.admin) front.set('admin', true)
  front.set(
    'vetoes',
    person.vetoes.map(
      (v) =>
        new Map<string, YamlValue>([
          ['text', v.text],
          ['target', v.target],
          ['label', v.label],
          ['date', v.date],
          ...(v.edited === undefined
            ? []
            : [['edited', v.edited] as [string, YamlValue]]),
        ]),
    ),
  )
  if (person.adjustments.length > 0)
    front.set(
      'adjustments',
      person.adjustments.map(
        (a) =>
          new Map<string, YamlValue>([
            ['link', a.link],
            ['level', a.level],
            ['date', a.date],
          ]),
      ),
    )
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
  if (person.birthYear !== undefined)
    front.set('birth_year', pyInt(person.birthYear))
  if (person.swipeTutorial !== undefined)
    front.set('swipe_tutorial', person.swipeTutorial)
  if (person.traktEdits !== undefined && person.traktEdits.length > 0)
    front.set('trakt_edits', encodeTraktEdits(person.traktEdits))
  if (person.hiddenSessions !== undefined && person.hiddenSessions.length > 0)
    front.set('hidden_sessions', [...person.hiddenSessions])
  return front
}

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
    if ((yield* store.read(personFile(slug))) !== null)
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
