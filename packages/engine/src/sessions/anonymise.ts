// A Session another Conta still sees, after a Presente deleted her Conta
// (#606): she stays as "Pessoa excluída" under a slug of her own in the
// Session (`pessoa-excluida`, `pessoa-excluida-2`...), so the Presentes
// keep their number, and everything she said goes: each entry of a list
// with her as `person` (her reactions, Votos, replies, group picks), her
// Evidence in the body, and her name wherever the text has it. An open
// Session goes on without her: she leaves its current Presentes, so a redo
// does not look for her.

import {
  isMapping,
  isSequence,
  pyTruthy,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { DELETED_NAME, scrubWords } from '../data/erasure.ts'

export const DELETED_SLUG = 'pessoa-excluida'

/** Whether a Presente's slug is one of a deleted Pessoa. */
const isDeletedSlug = (slug: string): boolean =>
  slug === DELETED_SLUG || /^pessoa-excluida-\d+$/u.test(slug)

/** The name the Cartaz gives a Presente the database does not know. */
export const presenteName = (
  slug: string,
  names: ReadonlyMap<string, string>,
): string => names.get(slug) ?? (isDeletedSlug(slug) ? DELETED_NAME : slug)

/** A Pessoa that went, as the Session names her. */
export interface Gone {
  readonly slug: string
  readonly name: string
}

/** Fields whose text is a film's or an entity's, never a Pessoa's. */
const NOT_SCRUBBED = new Set(['id', 'title', 'name', 'film'])

const strings = (value: YamlValue, into: Set<string>): Set<string> => {
  if (typeof value === 'string') into.add(value)
  else if (isSequence(value)) for (const v of value) strings(v, into)
  else if (isMapping(value))
    for (const [k, v] of value) {
      into.add(k)
      strings(v, into)
    }
  return into
}

/** Her block in the body's Recomendação: `   - Ana` and the lines under
 * it. */
const dropBlocks = (body: string, names: ReadonlySet<string>): string => {
  const out: string[] = []
  let under: number | null = null
  for (const line of body.split('\n')) {
    const indent = line.length - line.trimStart().length
    if (under !== null && line.trim() !== '' && indent > under) continue
    under = null
    const item = /^(\s*)- (.+)$/u.exec(line)
    if (item !== null && names.has(item[2] ?? '')) {
      under = (item[1] ?? '').length
      continue
    }
    out.push(line)
  }
  return out.join('\n')
}

/** The Session without the Pessoas that went. */
export const anonymiseSession = (
  front: YamlMapping,
  body: string,
  gone: readonly Gone[],
): { readonly front: YamlMapping; readonly body: string } => {
  const taken = strings(front, new Set())
  const slugs = new Map<string, string>()
  for (const person of gone) {
    if (!taken.has(person.slug)) continue
    let n = 1
    let slug = DELETED_SLUG
    while (taken.has(slug)) slug = `${DELETED_SLUG}-${++n}`
    taken.add(slug)
    slugs.set(person.slug, slug)
  }
  const names = gone.map((p) => p.name)
  const walk = (value: YamlValue, key: string | null): YamlValue => {
    if (typeof value === 'string') {
      const slug = slugs.get(value)
      if (slug !== undefined) return slug
      return key !== null && NOT_SCRUBBED.has(key)
        ? value
        : scrubWords(value, names)
    }
    if (isSequence(value))
      return value
        .filter((item) => {
          const person = isMapping(item) ? item.get('person') : undefined
          return !(typeof person === 'string' && slugs.has(person))
        })
        .map((item) => walk(item, key))
    if (isMapping(value))
      return new Map(
        [...value].map(([k, v]) => [slugs.get(k) ?? k, walk(v, k)]),
      )
    return value
  }
  const next = new Map(walk(front, null) as YamlMapping)
  const attendees = next.get('attendees')
  if (!pyTruthy(next.get('feedback') ?? null) && isSequence(attendees))
    next.set(
      'attendees',
      attendees.filter(
        (slug) => typeof slug !== 'string' || !isDeletedSlug(slug),
      ),
    )
  return {
    front: next,
    body: scrubWords(dropBlocks(body, new Set(names)), names),
  }
}
