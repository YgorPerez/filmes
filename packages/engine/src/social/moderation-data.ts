// The documents of Moderação (#603, map #459), which the visibility rule
// reads and `moderation.ts` writes:
//
//   blocks/<slug>.md          whom she blocks: `blocking: [{person, since}]`
//   moderation/hidden.md      what the admins hid: `hidden: [{target, by,
//                             on, reason}]`
//   moderation/flags/<id>.md  one Denúncia: reporter, target, owner,
//                             reason, on,
//                             status (and resolved_by, resolved_on); the
//                             text is the body
//
// A target is `<kind>:<id>` (`profile:beto`). The Oculto mark lives here,
// keyed by the target, not in the item's own document: the Diário (#592),
// the Listas (#595) and the Comentários públicos (#601) need no field for
// it, only their kind in `TARGET_KINDS` of `moderation.ts`, found by
// `socialTarget` (`targets.ts`).

import { Effect } from 'effect'
import { isIsoDate } from '../compat/parse.ts'
import { DataStore } from '../data/DataStore.ts'
import { formatMarkdown, parseMarkdown } from '../data/markdown.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

const BLOCKS_FOLDER = 'blocks'
const FLAGS_FOLDER = 'moderation/flags'
const HIDDEN_FILE = 'moderation/hidden.md'

const blocksFile = (slug: string) => `${BLOCKS_FOLDER}/${slug}.md`
export const flagFile = (id: string) => `${FLAGS_FOLDER}/${id}.md`

/** One Pessoa she blocks, since the day she did. */
export interface Block {
  readonly person: string
  readonly since: string
}

/** Oculto [hidden]: who hid the target, when and why. */
export interface HiddenMark {
  readonly target: string
  readonly by: string
  readonly on: string
  readonly reason: string
}

export const FLAG_REASONS = [
  'spam',
  'harassment',
  'hate',
  'sexual',
  'spoiler',
  'other',
] as const
export type FlagReason = (typeof FLAG_REASONS)[number]

export const FLAG_STATUSES = ['open', 'resolved', 'dismissed'] as const
export type FlagStatus = (typeof FLAG_STATUSES)[number]

/** Denúncia [flag], as its document keeps it. */
export interface Flag {
  readonly id: string
  readonly reporter: string
  readonly target: string
  /** Whose the target is. */
  readonly owner: string
  readonly reason: FlagReason
  readonly text: string
  readonly on: string
  readonly status: FlagStatus
  readonly resolvedBy?: string
  readonly resolvedOn?: string
}

const invalid = (file: string, what: string) =>
  engineError('invalid_data', `${file}: ${what}`)

const text = (fields: YamlMapping, key: string) => {
  const value = fields.get(key)
  return value === undefined || value === null ? null : pyStrValue(value)
}

const date = (fields: YamlMapping, key: string) => {
  const value = text(fields, key)
  return value !== null && isIsoDate(value) ? value : null
}

/** The frontmatter's list under `key`, each item a mapping. */
const readList = (
  path: string,
  key: string,
): Effect.Effect<readonly YamlMapping[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const content = yield* store.read(path)
    if (content === null) return []
    const file = yield* store.locate(path)
    const { frontmatter } = yield* parseMarkdown(file, content)
    const list = isMapping(frontmatter) ? (frontmatter.get(key) ?? []) : null
    if (!isSequence(list) || !list.every(isMapping))
      return yield* invalid(file, `'${key}' não é uma lista`)
    return list
  })

const writeList = (
  path: string,
  key: string,
  items: readonly YamlMapping[],
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.write(path, formatMarkdown(new Map([[key, items]]))),
  )

// --- blocks ------------------------------------------------------------------

/** Whom the Pessoa blocks; none without her document. */
export const readBlocks = (
  slug: string,
): Effect.Effect<readonly Block[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const path = blocksFile(slug)
    const items = yield* readList(path, 'blocking')
    return yield* Effect.forEach(items, (fields) => {
      const person = text(fields, 'person')
      const since = date(fields, 'since')
      return person === null || since === null
        ? Effect.fail(invalid(path, 'Bloqueio inválido'))
        : Effect.succeed({ person, since })
    })
  })

export const writeBlocks = (slug: string, blocks: readonly Block[]) =>
  writeList(
    blocksFile(slug),
    'blocking',
    blocks.map(
      (b) =>
        new Map([
          ['person', b.person],
          ['since', b.since],
        ]),
    ),
  )

/** Every pair blocked, either way, as `a\nb` both orders. */
export const blockedPairs: Effect.Effect<
  ReadonlySet<string>,
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const store = yield* DataStore
  const pairs = new Set<string>()
  for (const path of yield* store.list(BLOCKS_FOLDER)) {
    const slug = path.slice(BLOCKS_FOLDER.length + 1, -'.md'.length)
    for (const b of yield* readBlocks(slug)) {
      pairs.add(`${slug}\n${b.person}`)
      pairs.add(`${b.person}\n${slug}`)
    }
  }
  return pairs
})

// --- hidden ------------------------------------------------------------------

/** What the admins hid, by target. */
export const readHidden: Effect.Effect<
  ReadonlyMap<string, HiddenMark>,
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const items = yield* readList(HIDDEN_FILE, 'hidden')
  const marks = new Map<string, HiddenMark>()
  for (const fields of items) {
    const target = text(fields, 'target')
    const by = text(fields, 'by')
    const on = date(fields, 'on')
    if (target === null || by === null || on === null)
      return yield* invalid(HIDDEN_FILE, 'Oculto inválido')
    marks.set(target, { target, by, on, reason: text(fields, 'reason') ?? '' })
  }
  return marks
})

export const writeHidden = (marks: Iterable<HiddenMark>) =>
  writeList(
    HIDDEN_FILE,
    'hidden',
    [...marks].map(
      (m) =>
        new Map([
          ['target', m.target],
          ['by', m.by],
          ['on', m.on],
          ['reason', m.reason],
        ]),
    ),
  )

// --- flags -------------------------------------------------------------------

const isOneOf = <T extends string>(
  list: readonly T[],
  value: string | null,
): value is T => list.includes(value as T)

const decodeFlag = (
  id: string,
  path: string,
  fields: YamlValue,
  body: string,
): Effect.Effect<Flag, EngineError> => {
  const map = isMapping(fields) ? fields : new Map<string, YamlValue>()
  const reporter = text(map, 'reporter')
  const target = text(map, 'target')
  const owner = text(map, 'owner')
  const reason = text(map, 'reason')
  const on = date(map, 'on')
  const status = text(map, 'status')
  if (
    reporter === null ||
    target === null ||
    owner === null ||
    on === null ||
    !isOneOf(FLAG_REASONS, reason) ||
    !isOneOf(FLAG_STATUSES, status)
  )
    return Effect.fail(invalid(path, 'Denúncia inválida'))
  const resolvedBy = text(map, 'resolved_by')
  const resolvedOn = date(map, 'resolved_on')
  return Effect.succeed({
    id,
    reporter,
    target,
    owner,
    reason,
    text: body.trim(),
    on,
    status,
    ...(resolvedBy !== null && { resolvedBy }),
    ...(resolvedOn !== null && { resolvedOn }),
  })
}

/** Every Denúncia, oldest first (the ids count up). */
export const readFlags: Effect.Effect<readonly Flag[], EngineError, DataStore> =
  Effect.gen(function* () {
    const store = yield* DataStore
    const flags: Flag[] = []
    for (const path of yield* store.list(FLAGS_FOLDER)) {
      const content = yield* store.read(path)
      if (content === null) continue
      const file = yield* store.locate(path)
      const { frontmatter, body } = yield* parseMarkdown(file, content)
      const id = path.slice(FLAGS_FOLDER.length + 1, -'.md'.length)
      flags.push(yield* decodeFlag(id, file, frontmatter, body))
    }
    return flags
  })

export const writeFlag = (flag: Flag) =>
  Effect.flatMap(DataStore, (store) => {
    const fields = new Map<string, YamlValue>([
      ['reporter', flag.reporter],
      ['target', flag.target],
      ['owner', flag.owner],
      ['reason', flag.reason],
      ['on', flag.on],
      ['status', flag.status],
    ])
    if (flag.resolvedBy !== undefined)
      fields.set('resolved_by', flag.resolvedBy)
    if (flag.resolvedOn !== undefined)
      fields.set('resolved_on', flag.resolvedOn)
    return store.write(
      flagFile(flag.id),
      formatMarkdown(fields, flag.text === '' ? '' : `${flag.text}\n`),
    )
  })
