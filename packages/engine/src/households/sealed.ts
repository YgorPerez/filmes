import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'
import { Effect, Redacted } from 'effect'
import { Environment, engineError } from '../runtime/EngineError.ts'

// A Casa's secrets in users.sqlite: the debrid key (#1812), the DeepL key
// (#1944) and the OpenSubtitles.com password (#1956). Each is AES-256-GCM
// under the SHA-256 of FILMES_DEBRID_CHAVE, with its own nonce, in the
// columns `nonce`, `tag` and `ciphertext` (base64url) of its table. Outside
// the documents, so "Baixar meus dados" never carries them.

/** The sealed columns of a row. */
export interface Sealed {
  readonly nonce: string
  readonly tag: string
  readonly ciphertext: string
}

/** The row's sealed columns. */
export const sealedOf = (row: Record<string, unknown>): Sealed => ({
  nonce: String(row['nonce']),
  tag: String(row['tag']),
  ciphertext: String(row['ciphertext']),
})

/** The key, or `invalid_usage` saying what could not be done without it
 * ("guardar a chave do DeepL"). */
export const sealingKey = (what: string) =>
  Effect.gen(function* () {
    const env = yield* Environment
    if (env.debridKey === undefined)
      return yield* engineError(
        'invalid_usage',
        `não foi possível ${what}: FILMES_DEBRID_CHAVE não configurada`,
      )
    return createHash('sha256').update(Redacted.value(env.debridKey)).digest()
  })

export const seal = (key: Buffer, clear: string): Sealed => {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  const ciphertext = Buffer.concat([
    cipher.update(clear, 'utf8'),
    cipher.final(),
  ])
  return {
    nonce: nonce.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
  }
}

/** The clear text; throws when it no longer opens (the key changed). */
export const unseal = (key: Buffer, sealed: Sealed): string => {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(sealed.nonce, 'base64url'),
  )
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64url'))
  return Buffer.concat([
    decipher.update(Buffer.from(sealed.ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8')
}
