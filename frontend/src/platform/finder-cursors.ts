import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto'
import type { Engine, PersonLogin as Owner } from '@filmes/engine'

/** A sealed `next` of Amigos: the engine's key, up to 300, encrypted, in base64url. */
const SEALED_MAX = 512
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

/** The engine as her Conta: every call, the site's builders' too, runs as she does on the site. */
export const asHolder = (
  engine: Engine,
  { account, owner }: { account: string; owner: Owner },
): Engine => ({
  run: (effect, options) =>
    engine.run(effect, { owner: owner.person, account, ...options }),
  dispose: engine.dispose,
})

/** The sealing of the Amigos cursors, bound to her Conta. */
export function cursorsOf(key: Uint8Array, account: string) {
  return {
    openCursor: (read: string, sealed: string | null) => {
      if (sealed === null) return undefined
      if (sealed.length > SEALED_MAX) return null
      return openCursor(key, `${read}\0${account}`, sealed)
    },
    sealCursor: (read: string, next: string | null) =>
      sealCursor(key, `${read}\0${account}`, next),
  }
}
