import { signingKey } from './session-link'
import {
  createHash,
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto'
import { markEpisodes, unmarkEpisodes, type Engine } from '@filmes/engine'
import { reply } from './app-reply'
import type { Acting } from './people'

const NONCE_BYTES = 12
const TAG_BYTES = 16

// The engine's `next` of the Feed and of the Resenhas is its own key, which no client should forge: the phone gets it
// encrypted with a key of this purpose, bound to the read and to her Conta, an opaque `next` that only this server
// opens, and only for her.

const cursorCipherKey = (key: Uint8Array) =>
  createHmac('sha256', key).update('personal-cursor:v1').digest()

export function sealCursor(
  key: Uint8Array,
  bound: string,
  cursor: string | null,
) {
  if (cursor === null) return null
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = createCipheriv('aes-256-gcm', cursorCipherKey(key), nonce)
  cipher.setAAD(Buffer.from(bound))
  const body = Buffer.concat([cipher.update(cursor, 'utf8'), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url')
}

/** The engine's key inside a sealed `next` this server gave her for this read, or null. */
export function openCursor(key: Uint8Array, bound: string, sealed: string) {
  const bytes = Buffer.from(sealed, 'base64url')
  if (bytes.length <= NONCE_BYTES + TAG_BYTES) return null
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      cursorCipherKey(key),
      bytes.subarray(0, NONCE_BYTES),
    )
    decipher.setAAD(Buffer.from(bound))
    decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES))
    return Buffer.concat([
      decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    return null
  }
}

function progressAction({ show, upTo, undo }: Record<string, unknown>) {
  if (typeof show !== 'string' || !/^tt[0-9]+$/.test(show)) return
  if (typeof undo === 'string' && upTo === undefined) return { show, undo }
  if (typeof upTo === 'string' && undo === undefined) return { show, upTo }
}

export async function changeEpisodes(
  body: Record<string, unknown>,
  engine: Engine,
  owner: Acting,
  account: string,
  key: Uint8Array,
) {
  const action = progressAction(body)
  const invalid = () => reply({ error: 'invalid_request' }, 400)
  if (!action) return invalid()
  const { show, upTo, undo } = action
  const by = {
    person: owner.person,
    author: { name: owner.name, email: owner.email },
  }
  // Bind the exact additions to this account and show. An undo never accepts a caller's episode list.
  const bound = 'mark:' + account + '\0' + owner.person + '\0' + show
  if (undo !== undefined) {
    const payload = openCursor(key, bound, undo)
    const [ids, receipt] = payload?.split(':') ?? []
    if (!ids) return invalid()
    const result = await engine.run(
      unmarkEpisodes({ ...by, receipt, episodes: ids.split(',') }),
    )
    return result.exitCode === 0 ? reply({ ok: true }) : invalid()
  }
  const requestId = body.requestId
  if (requestId !== undefined && !validRequestId(requestId)) return invalid()
  const receipt = requestId
    ? episodeReceipt(bound, [show, upTo], requestId)
    : undefined
  const result = await engine.run(markEpisodes({ ...by, show, upTo, receipt }))
  if (result.exitCode !== 0) return invalid()
  const added = result.output.marked.map((item) => item.episode)
  const token = added.length
    ? added.join(',') + (receipt ? ':' + receipt : '')
    : null
  return reply({ ok: true, undo: sealCursor(key, bound, token) })
}

export const validRequestId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(value)
export const episodeReceipt = (actor: string, action: unknown, id: string) =>
  createHash('sha256')
    .update(JSON.stringify([actor, action, id]))
    .digest('hex')

export const episodeKey = () => signingKey(undefined, true)
