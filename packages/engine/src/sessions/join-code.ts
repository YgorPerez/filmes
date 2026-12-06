// The join code (#646): six characters an open Session keeps in its file
// (`join_code:`), typed on `/participar` from a TV browser or a borrowed
// phone instead of the long link. Letters without look-alikes and digits
// (no I, L, O, 0 or 1), read case-insensitive; random, and unique among
// the open Sessions. A told or deleted Session frees it: only an open one
// resolves.

import { Effect, Random } from 'effect'
import type { YamlMapping } from '../data/yaml.ts'
import { isOpen, readAnySession, sessionIds } from './file.ts'

export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const JOIN_CODE_LENGTH = 6

/** The code as typed: upper case, without spaces or dashes. */
const normalized = (typed: string) =>
  typed.toUpperCase().replaceAll(/[\s-]/gu, '')

const CODE = new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`, 'u')

/** The code a Session's frontmatter keeps, or null. */
export const joinCodeOf = (front: YamlMapping): string | null => {
  const code = front.get('join_code')
  return typeof code === 'string' ? code : null
}

/** Every Session's frontmatter, whichever Conta asks (#516: a code is
 * unique among them all); a deleted one is left out. */
const sessionFronts = Effect.gen(function* () {
  const fronts: Array<{ id: string; front: YamlMapping }> = []
  for (const id of yield* sessionIds) {
    const session = yield* readAnySession(id).pipe(
      Effect.catchIf(
        (error) => error.code === 'deleted_session',
        () => Effect.succeed(null),
      ),
    )
    if (session !== null) fronts.push({ id, front: session.frontmatter })
  }
  return fronts
})

/** A code no open Session has. */
export const newJoinCode = Effect.gen(function* () {
  const taken = new Set(
    (yield* sessionFronts).flatMap(({ front }) =>
      isOpen(front) ? (joinCodeOf(front) ?? []) : [],
    ),
  )
  for (;;) {
    let code = ''
    for (let i = 0; i < JOIN_CODE_LENGTH; i++)
      code +=
        JOIN_CODE_ALPHABET[
          yield* Random.nextIntBetween(0, JOIN_CODE_ALPHABET.length, {
            halfOpen: true,
          })
        ]
    if (!taken.has(code)) return code
  }
})

/** What a typed code leads to: its open Session, a told one, or none. */
export type JoinCodeMatch =
  | { readonly status: 'open'; readonly session: string }
  | { readonly status: 'told' }
  | { readonly status: 'unknown' }

/** The Session a typed code names. An open Session wins over a told one
 * that had the same code before. */
export const sessionByCode = (typed: string) =>
  Effect.gen(function* () {
    const code = normalized(typed)
    if (!CODE.test(code)) return { status: 'unknown' } as JoinCodeMatch
    const matches = (yield* sessionFronts).filter(
      ({ front }) => joinCodeOf(front) === code,
    )
    const open = matches.find(({ front }) => isOpen(front))
    if (open) return { status: 'open', session: open.id } as JoinCodeMatch
    return (
      matches.length > 0 ? { status: 'told' } : { status: 'unknown' }
    ) as JoinCodeMatch
  })
