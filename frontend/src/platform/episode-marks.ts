import { serverEnv } from './server-env'
import { signingKey } from './session-link'
import {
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
    const ids = openCursor(key, bound, undo)
    if (!ids) return invalid()
    const result = await engine.run(
      unmarkEpisodes({ ...by, episodes: ids.split(',') }),
    )
    return result.exitCode === 0 ? reply({ ok: true }) : invalid()
  }
  const requestId = body.requestId
  if (
    requestId !== undefined &&
    (typeof requestId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(requestId))
  )
    return invalid()
  const save = async () => {
    const result = await engine.run(markEpisodes({ ...by, show, upTo }))
    if (result.exitCode !== 0) return undefined
    const added = result.output.marked.map((item) => item.episode)
    return sealCursor(key, bound, added.length ? added.join(',') : null)
  }
  const undoToken = requestId
    ? await episodeReceipt(
        createHmac('sha256', key)
          .update(JSON.stringify([bound, upTo, requestId]))
          .digest('hex'),
        save,
      )
    : await save()
  return undoToken === undefined
    ? invalid()
    : reply({ ok: true, undo: undoToken })
}

// Coalesce concurrent retries and recover the exact additions after a lost response.
// Only the undo result is retained. Eviction falls back to the engine's idempotent mark.
type Saved = Promise<string | null | undefined>
const recent = new Map<string, Saved>()
export async function episodeReceipt(id: string, save: () => Saved) {
  const previous = recent.get(id)
  if (previous) return previous
  const pending = save()
  recent.set(id, pending)
  if (recent.size > 512) recent.delete(recent.keys().next().value!)
  let saved
  try {
    saved = await pending
    return saved
  } finally {
    if (saved === undefined && recent.get(id) === pending) recent.delete(id)
  }
}

export const episodeKey = () =>
  signingKey(serverEnv(process.env).AUTH_DATABASE_PATH, true)
