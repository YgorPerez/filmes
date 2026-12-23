// The source maps' way from the job that builds to the one with the key (#2923). The build runs code that merged with
// nobody reading it, so it never has `FILMES_SOURCE_MAPS_KEY`; and a run of this public repository never holds an open
// map. The build gets a public key made from the secret and closes the maps to it; the job with the secret, which runs
// nothing of the build's, opens them and seals them as the server reads them.
//
//   node frontend/scripts/map-box.ts public          # the public key; needs FILMES_SOURCE_MAPS_KEY
//   node frontend/scripts/map-box.ts seal <folder>   # each closed map in it, sealed in its place; the same
//
// Only Node's own modules and ours that import no other: it runs with no install.
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  type KeyObject,
} from 'node:crypto'
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { sealMap, type BuiltMap } from '../server/source-maps.ts'

/** What PKCS#8 has before the 32 bytes of an X25519 private key. */
const PRIVATE = Buffer.from('302e020100300506032b656e04220420', 'hex')
const NAME = 'filmes source maps'
/** Of a public key in SPKI, of the tag, and of the nonce. */
const [KEY_BYTES, TAG_BYTES] = [44, 16]
const NONCE = Buffer.alloc(12)

const privateKeyOf = (secret: string) =>
  createPrivateKey({
    key: Buffer.concat([
      PRIVATE,
      createHash('sha256').update(`${NAME}\n${secret}`).digest(),
    ]),
    format: 'der',
    type: 'pkcs8',
  })

const spki = (key: KeyObject) => key.export({ format: 'der', type: 'spki' })

export const publicKeyOf = (secret: string) =>
  spki(createPublicKey(privateKeyOf(secret))).toString('base64url')

/** The key of one box: its sender's pair is new each time, so the nonce never
 * meets the same key twice. */
const boxKey = (privateKey: KeyObject, publicKey: KeyObject, sender: Buffer) =>
  Buffer.from(
    hkdfSync(
      'sha256',
      diffieHellman({ privateKey, publicKey }),
      sender,
      NAME,
      32,
    ),
  )

const readKey = (key: Buffer) =>
  createPublicKey({ key, format: 'der', type: 'spki' })

/** `map`, for whoever has the secret `publicKey` was made from. */
export function closeMap(map: BuiltMap, publicKey: string) {
  const pair = generateKeyPairSync('x25519')
  const sender = spki(pair.publicKey)
  const receiver = readKey(Buffer.from(publicKey, 'base64url'))
  const key = boxKey(pair.privateKey, receiver, sender)
  const cipher = createCipheriv('aes-256-gcm', key, NONCE)
  const text = cipher.update(gzipSync(JSON.stringify(map)))
  return Buffer.concat([sender, text, cipher.final(), cipher.getAuthTag()])
}

export function openMap(box: Buffer, secret: string) {
  const sender = box.subarray(0, KEY_BYTES)
  const key = boxKey(privateKeyOf(secret), readKey(sender), sender)
  const cipher = createDecipheriv('aes-256-gcm', key, NONCE)
  cipher.setAuthTag(box.subarray(-TAG_BYTES))
  const text = cipher.update(box.subarray(KEY_BYTES, -TAG_BYTES))
  return JSON.parse(
    gunzipSync(Buffer.concat([text, cipher.final()])).toString(),
  ) as BuiltMap
}

/** Refuses a folder with a link, which would have this machine read or write
 * another file, or send it on. */
export function plainFiles(folder: string): string[] {
  if (!lstatSync(folder).isDirectory())
    throw new Error(`${folder} is not a folder.`)
  return readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(
    (name) => {
      const found = lstatSync(join(folder, name))
      if (!found.isFile() && !found.isDirectory())
        throw new Error(`${name} is not a plain file.`)
      return found.isFile()
    },
  )
}

/** Each map of `folder` closed by the build, sealed in its place. */
export function sealClosed(folder: string, secret: string) {
  const names = plainFiles(folder)
  for (const name of names) {
    const file = join(folder, name)
    const map = openMap(readFileSync(file), secret)
    writeFileSync(file, sealMap(basename(name), map, secret))
  }
  return names.length
}

if (import.meta.main) {
  const secret = process.env.FILMES_SOURCE_MAPS_KEY
  const [mode, folder] = process.argv.slice(2)
  if (!secret) throw new Error('FILMES_SOURCE_MAPS_KEY is missing.')
  if (mode === 'public') console.log(publicKeyOf(secret))
  else if (mode === 'seal' && folder)
    console.log(`[map-box] ${sealClosed(folder, secret)} maps sealed.`)
  else throw new Error('Usage: node scripts/map-box.ts public | seal <folder>')
}
