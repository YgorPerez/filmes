// The codes a Finder TV or phone shows while it waits to be let into a Casa
// (ADR 0014, #4634). Both containers of a deploy open this SQLite
// (`FILMES_TV_CODES`, in the volume; in memory without it), so a code goes on
// through the swap and only one of them lets it in. A copy of the file opens
// nothing: it has a digest of the TV's secret and of the phone's name for
// itself, and a grant sealed to a key only that secret gives. Every operation
// throws when the store cannot be used.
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
  randomBytes,
  randomInt,
} from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

/** How long a code can be confirmed, in seconds. */
export const CODE_LIFETIME = 600
/** How long past its code a confirmed grant waits to be collected (#4636). A TV
 * whose screensaver came on stops asking, and an hour covers someone who
 * confirms on the phone and wakes the TV later. More would leave the Casa
 * listing a TV that never signed in for longer. */
const GRANT_GRACE = 3_600_000
/** How long a confirmation holds its code while the Casa is written. One whose
 * server could not give the code back loses it after this, and the code can be
 * confirmed again (#4633). */
const RESERVE_LEASE = 60_000
const MAX_PENDING = 512
const MAX_PER_CLIENT = 10
/** How long the store can still say why a code ended, for the log. */
const ENDED_KEPT = 3_600_000

type Asked = {
  phone: boolean
  target: boolean
  client: string
  installation: string | undefined
  /** The name of a TV paired by its browser's page (#4024), whose grant only
   * that page collects, in a cookie. */
  webName: string | undefined
}
export type Reserved = Omit<Asked, 'client' | 'installation'> & {
  /** The SHA-256 of what the phone said it is (`PhoneInstallation`). */
  installation: { kept: string } | undefined
  /** Which reservation holds the code: until when it does. */
  lease: number
}
type Grant = { deviceToken: string; id: string }
/** A device that a confirmed code put in a Casa. */
type Device = { household: string; id: string }
/** Why a code is no good. */
export type Ended = 'expired' | 'used' | 'unknown'
/** Why a code cannot be confirmed now: another confirmation holds it, and it
 * may come back. Not a wrong guess. */
export type Taken = Ended | 'reserved'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS tv_codes (
    code TEXT PRIMARY KEY,
    poll_digest TEXT NOT NULL UNIQUE,
    public_key TEXT NOT NULL,
    client TEXT NOT NULL,
    phone INTEGER NOT NULL,
    target INTEGER NOT NULL,
    installation TEXT,
    web_name TEXT,
    expires INTEGER NOT NULL,
    reserved_until INTEGER NOT NULL DEFAULT 0,
    sealed_grant BLOB,
    household TEXT,
    device TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS tv_codes_uncollected (
    device TEXT PRIMARY KEY,
    household TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS tv_codes_ended (
    poll_digest TEXT PRIMARY KEY,
    code TEXT NOT NULL,
    reason TEXT NOT NULL,
    until INTEGER NOT NULL
  ) STRICT;`

function open() {
  const db = new DatabaseSync(process.env.FILMES_TV_CODES ?? ':memory:', {
    timeout: 500,
  })
  try {
    db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; ${SCHEMA}`)
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const newCode = () =>
  Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('')

const digestOf = (pollToken: string) =>
  createHash('sha256').update(pollToken).digest('hex')

// Who confirms has the short code alone, so the grant is sealed to a public
// key made from the `pollToken` when the code was issued: X25519 with a key of
// its own for each grant, then AES-256-GCM.

/** What comes before the 32 bytes of an X25519 private key in PKCS #8. */
const X25519_PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex')

const privateKeyOf = (pollToken: string) =>
  createPrivateKey({
    key: Buffer.concat([
      X25519_PKCS8,
      Buffer.from(hkdfSync('sha256', pollToken, '', 'finder tv key', 32)),
    ]),
    format: 'der',
    type: 'pkcs8',
  })

const rawPublic = (key: KeyObject) => key.export({ format: 'jwk' }).x!
const publicKeyFrom = (x: string) =>
  createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x }, format: 'jwk' })

const sealingKey = (
  privateKey: KeyObject,
  publicKey: KeyObject,
  sender: string,
) =>
  Buffer.from(
    hkdfSync(
      'sha256',
      diffieHellman({ privateKey, publicKey }),
      sender,
      'finder tv grant',
      32,
    ),
  )

function seal(grant: Grant, publicKey: string) {
  const once = generateKeyPairSync('x25519')
  const sender = rawPublic(once.publicKey)
  const key = sealingKey(once.privateKey, publicKeyFrom(publicKey), sender)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const text = [cipher.update(JSON.stringify(grant), 'utf8'), cipher.final()]
  return Buffer.concat([
    Buffer.from(sender, 'base64url'),
    iv,
    cipher.getAuthTag(),
    ...text,
  ])
}

function unseal(sealed: Uint8Array, pollToken: string): Grant {
  const box = Buffer.from(sealed)
  const sender = box.subarray(0, 32).toString('base64url')
  const key = sealingKey(privateKeyOf(pollToken), publicKeyFrom(sender), sender)
  const decipher = createDecipheriv('aes-256-gcm', key, box.subarray(32, 44))
  decipher.setAuthTag(box.subarray(44, 60))
  const text = [decipher.update(box.subarray(60)), decipher.final()]
  return JSON.parse(Buffer.concat(text).toString('utf8')) as Grant
}

/** All or nothing, and alone in the store while it runs. */
function alone<A>(db: DatabaseSync, run: () => A) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const done = run()
    db.exec('COMMIT')
    return done
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

/** Codes past their time leave, and only why they ended stays a while. A grant
 * nobody collected leaves its device to be taken out of the Casa. */
function prune(db: DatabaseSync, now: number) {
  db.prepare(
    `INSERT OR REPLACE INTO tv_codes_ended
     SELECT poll_digest, code, 'expired', ? FROM tv_codes WHERE expires <= ?`,
  ).run(now + ENDED_KEPT, now)
  db.prepare(
    `INSERT OR IGNORE INTO tv_codes_uncollected
     SELECT device, household FROM tv_codes
     WHERE expires <= ? AND sealed_grant IS NOT NULL`,
  ).run(now)
  db.prepare('DELETE FROM tv_codes WHERE expires <= ?').run(now)
  db.prepare('DELETE FROM tv_codes_ended WHERE until <= ?').run(now)
}

function endedAs(
  db: DatabaseSync,
  column: 'code' | 'poll_digest',
  value: string,
): Ended {
  const row = db
    .prepare(
      `SELECT reason FROM tv_codes_ended WHERE ${column} = ?
       ORDER BY until DESC LIMIT 1`,
    )
    .get(value)
  return (row?.reason as Ended | undefined) ?? 'unknown'
}

function issue(db: DatabaseSync, now: number, asked: Asked) {
  prune(db, now)
  const { pending, mine } = db
    .prepare(
      // A confirmed code waits for its TV past its time, and no longer for
      // anyone to type it.
      `SELECT count(*) AS pending, count(*) FILTER (WHERE client = ?) AS mine
       FROM tv_codes WHERE sealed_grant IS NULL`,
    )
    .get(asked.client) as { pending: number; mine: number }
  if (pending >= MAX_PENDING || mine >= MAX_PER_CLIENT) return null
  const pollToken = randomBytes(32).toString('base64url')
  const publicKey = rawPublic(createPublicKey(privateKeyOf(pollToken)))
  const insert = db.prepare(
    `INSERT INTO tv_codes (code, poll_digest, public_key, client, phone, target,
       installation, web_name, expires)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (code) DO NOTHING`,
  )
  let code: string
  do code = newCode()
  while (
    insert.run(
      code,
      digestOf(pollToken),
      publicKey,
      asked.client,
      Number(asked.phone),
      Number(asked.target),
      asked.installation === undefined ? null : digestOf(asked.installation),
      asked.webName ?? null,
      now + CODE_LIFETIME * 1000,
    ).changes === 0
  )
  return { code, pollToken }
}

function reserve(
  db: DatabaseSync,
  now: number,
  code: string,
): Reserved | Taken {
  prune(db, now)
  const row = db
    .prepare(
      `UPDATE tv_codes SET reserved_until = ?
       WHERE code = ? AND reserved_until <= ? AND sealed_grant IS NULL
         AND expires > ?
       RETURNING phone, target, installation, web_name, reserved_until`,
    )
    .get(now + RESERVE_LEASE, code, now, now)
  if (row) {
    const installation = row.installation as string | null
    return {
      phone: row.phone === 1,
      target: row.target === 1,
      installation: installation === null ? undefined : { kept: installation },
      webName: (row.web_name as string | null) ?? undefined,
      lease: row.reserved_until as number,
    }
  }
  const held = db
    .prepare('SELECT sealed_grant IS NULL AS open FROM tv_codes WHERE code = ?')
    .get(code)
  if (held) return held.open === 1 ? 'reserved' : 'used'
  return endedAs(db, 'code', code)
}

/** False when the code ended, or its reservation passed to another, while the
 * Casa was written. */
function approve(
  db: DatabaseSync,
  now: number,
  code: string,
  lease: number,
  household: string,
  grant: Grant,
) {
  const row = db
    .prepare(
      `SELECT public_key FROM tv_codes
       WHERE code = ? AND reserved_until = ? AND expires > ?`,
    )
    .get(code, lease, now)
  if (!row) return false
  const { changes } = db
    .prepare(
      `UPDATE tv_codes SET sealed_grant = ?, household = ?, device = ?,
         expires = expires + ?
       WHERE code = ? AND reserved_until = ? AND sealed_grant IS NULL`,
    )
    .run(
      seal(grant, row.public_key as string),
      household,
      grant.id,
      GRANT_GRACE,
      code,
      lease,
    )
  return changes === 1
}

function collect(
  db: DatabaseSync,
  now: number,
  pollToken: string,
  web: boolean,
): Grant | Ended | 'pending' | 'forbidden' {
  const digest = digestOf(pollToken)
  const row = db
    .prepare(
      `SELECT expires, web_name IS NOT NULL AS web,
         sealed_grant IS NOT NULL AS granted
       FROM tv_codes WHERE poll_digest = ?`,
    )
    .get(digest)
  if (!row) return endedAs(db, 'poll_digest', digest)
  if (now >= (row.expires as number)) return 'expired'
  // The page's grant leaves the server only in its cookie.
  if ((row.web === 1) !== web) return 'forbidden'
  if (row.granted === 0) return 'pending'
  const taken = alone(db, () => {
    const gone = db
      .prepare(
        `DELETE FROM tv_codes WHERE poll_digest = ? AND sealed_grant IS NOT NULL
         RETURNING code, sealed_grant`,
      )
      .get(digest)
    if (gone)
      db.prepare(
        "INSERT OR REPLACE INTO tv_codes_ended VALUES (?, ?, 'used', ?)",
      ).run(digest, gone.code!, now + ENDED_KEPT)
    return gone
  })
  return taken ? unseal(taken.sealed_grant as Uint8Array, pollToken) : 'used'
}

/** The store as one server uses it, opened on the first code. */
export function tvCodes(now: () => number) {
  let opened: DatabaseSync | undefined
  const db = () => (opened ??= open())
  return {
    /** A new code and the secret that collects its grant; null when too many
     * wait. */
    issue: (asked: Asked) => alone(db(), () => issue(db(), now(), asked)),
    /** Takes the code before the Casa is written, for one caller alone, or says
     * why nobody can. */
    reserve: (code: string) => alone(db(), () => reserve(db(), now(), code)),
    /** The Casa said no: the code can be confirmed again. One this cannot
     * give back is free once its lease passes. */
    release(code: string, lease: number) {
      db()
        .prepare(
          `UPDATE tv_codes SET reserved_until = 0
           WHERE code = ? AND reserved_until = ? AND sealed_grant IS NULL`,
        )
        .run(code, lease)
    },
    approve: (code: string, lease: number, household: string, grant: Grant) =>
      approve(db(), now(), code, lease, household, grant),
    /** The grant, once, for who has the secret. */
    collect: (pollToken: string, web: boolean) =>
      collect(db(), now(), pollToken, web),
    /** The devices still in a Casa whose grant nobody collected in time. */
    uncollected: () =>
      alone(db(), () => {
        prune(db(), now())
        return db()
          .prepare('SELECT household, device AS id FROM tv_codes_uncollected')
          .all() as Device[]
      }),
    /** A device the Casa could not take out when its code ended, for the
     * sweep to try again. */
    strand(device: Device) {
      db()
        .prepare('INSERT OR IGNORE INTO tv_codes_uncollected VALUES (?, ?)')
        .run(device.id, device.household)
    },
    /** The Casa no longer has the device. */
    removed(id: string) {
      db().prepare('DELETE FROM tv_codes_uncollected WHERE device = ?').run(id)
    },
    close() {
      opened?.close()
      opened = undefined
    },
  }
}
