import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto'
import {
  ACCESS_REVOKED,
  type ServiceAccess,
  type ServiceConnection,
  type StagedSync,
  type SyncRecord,
} from '@filmes/engine'
import { serviceNames, type ServiceId } from '@filmes/engine/service-ids'
import {
  callbackPath,
  disconnectPath,
  servicePath,
} from '#/content/connected-services'
import type { ServiceError } from '@filmes/finder/service-connections'
import { attemptLimit } from './attempt-limit'
import type { PeopleDirectory } from './people-directory'
import {
  LOGIN_ENDS,
  openAuthDatabase,
  serverEnv,
  tokenHash,
} from './server-env'

// The login of a connected service (#4193): a Pessoa's consent, the way to the service and back, and the tokens it gives,
// renewed while she stays connected. It is the same for every service; a `ServiceProvider` has only what differs, and
// each one lives in a file of its own (`trakt.ts`). What the service's lists mean is the engine's
// (`packages/engine/src/sources/connected-service.ts`). Server only.

type Env = ReturnType<typeof serverEnv>

/** The app as the service knows it. */
interface ServiceApp {
  readonly clientId: string
  readonly clientSecret?: string
}

/** What is asked for tokens: a code or a refresh token, with its type. */
export type OAuthGrant = Readonly<Record<string, string>>

type ServiceRequest = readonly [url: string, init: RequestInit]

/** What is of one service alone. */
export interface ServiceProvider {
  readonly service: ServiceId
  /** As the log names it. */
  readonly name: string
  /** Its app here, from the environment; null without one. */
  readonly app: (env: Env) => ServiceApp | null
  /** The page there that asks for her yes. `password`: there is none, and
   * her password there comes in the form and is traded for tokens at once. */
  readonly authorize: 'password' | AuthorizePage
  /** Whether it gives a refresh token. Without one, the end of the token is
   * the end of the connection. */
  readonly refreshes: boolean
  /** What it says of a refresh token that is no good, besides
   * `invalid_grant`. */
  readonly refusals?: readonly string[]
  /** When a token given at `now` ends, for a service whose answer may not say
   * it. */
  readonly endOf?: (access: string, now: number) => number
  /** The request that trades `grant` for tokens. */
  readonly token: (
    grant: OAuthGrant,
    app: ServiceApp & { readonly redirectUri: string },
  ) => ServiceRequest
  /** The request that takes the access back; absent where there is none. */
  readonly revoke?: (access: string, app: ServiceApp) => ServiceRequest
}

/** Where the service asks her. */
interface AuthorizePage {
  readonly url: string
  readonly params?: Readonly<Record<string, string>>
  /** How the way back is proved to be of who left: S256, the verifier
   * itself, or not at all where the service has no PKCE. */
  readonly pkce: 'S256' | 'plain' | null
  /** What its `iss` says on the way back (RFC 9207), for a service that
   * sends one: another's answer is not taken for its own. */
  readonly issuer?: string
}

/** What a grant's row seals. Trakt's from before the seam have this shape. */
interface ServiceTokens {
  readonly mediaWrite?: boolean
  readonly access: string
  readonly refresh: string | null
  readonly expiresAt: number
}

export interface ServiceIdentity {
  readonly person: string
  readonly email: string
}

/** A signed-in Pessoa: `sessionHash` is her login's. */
export type ServiceVisitor = ServiceIdentity & { readonly sessionHash: string }

interface Attempt extends ServiceVisitor {
  readonly state: string
}

/** The service refused the refresh token (`invalid_grant`): revoked there, or
 * spent. The grant cannot be renewed any more. */
class GrantRefused extends Error {
  constructor(name: string) {
    super(`${name} refused the refresh token`)
  }
}

/** The service did not take her password: it is wrong, or the Finder has sent
 * it too many in this minute. */
class LoginRefused extends Error {
  constructor(
    name: string,
    readonly why: 'senha' | 'fila',
  ) {
    super(`${name} refused the login`)
  }
}

const MINUTE_MS = 60_000
/** Tries of a password, of one Pessoa and of everybody at one service, in this
 * process. All of them reach the service from the server's one address: Kitsu
 * takes 15 a minute from it, the renewals among them. */
const TRIES = attemptLimit({
  max: 5,
  windowMs: 15 * MINUTE_MS,
  waitMs: 15 * MINUTE_MS,
})
const ALL_TRIES = attemptLimit({
  max: 10,
  windowMs: MINUTE_MS,
  waitMs: MINUTE_MS,
})
/** Longer than any login there. */
const LONGEST = 500

/** Where a service's rows are. Trakt keeps the tables it had before the seam,
 * and every other shares one pair. Both images open auth.sqlite during a
 * deploy, and a rollback brings the old one back; a refresh token serves once,
 * so two copies of a Trakt grant, kept in step by triggers, would have one spent
 * whenever the images renew at the same time. In one row, each image sees the
 * lease and the tokens of the other. `service` has a default in Trakt's tables,
 * so the SQL is the same for all and the old image's still runs. */
const tablesOf = (service: ServiceId) =>
  service === 'trakt'
    ? { grants: 'trakt_grants', attempts: 'trakt_attempts' }
    : { grants: 'service_grants', attempts: 'service_attempts' }

/** The lease of a disconnect, which no sync gets while her data goes. */
const LEAVING = 'leaving '
/** Longer than any write of her data waits. */
const LEAVING_MS = 5 * 60_000

/** A sync record on hold, as `service_syncs.staged` has it. */
interface Staged {
  readonly id: string
  /** The run that left it. */
  readonly lease: string
  readonly record: SyncRecord
}

/** OAuth material stays in the VPS's auth database. The environment key is
 * separate from the database, and the ciphertext is bound to its Pessoa and,
 * but on Trakt's, which are from before, to its service. */
class ServiceStore {
  private readonly grants: string
  private readonly attempts: string

  constructor(
    private readonly provider: Pick<ServiceProvider, 'service' | 'name'>,
    private readonly database: string,
    private readonly key: Buffer,
  ) {
    const { grants, attempts } = tablesOf(provider.service)
    this.grants = grants
    this.attempts = attempts
  }

  begin(attempt: Attempt, verifier: string, now: number) {
    using db = openAuthDatabase(this.database)
    db.prepare(`DELETE FROM ${this.attempts} WHERE expires_at <= ?`).run(now)
    db.prepare(
      `INSERT OR REPLACE INTO ${this.attempts} (service, person, state_hash, session_hash, verifier, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      this.provider.service,
      attempt.person,
      tokenHash(attempt.state),
      attempt.sessionHash,
      verifier,
      now + 600_000,
    )
  }

  claim({ person, state, sessionHash }: Attempt, now: number) {
    using db = openAuthDatabase(this.database)
    const row = db
      .prepare(
        `UPDATE ${this.attempts} SET claimed = 1
       WHERE service = ? AND person = ? AND state_hash = ? AND session_hash = ? AND expires_at > ? AND claimed = 0
       RETURNING verifier`,
      )
      .get(this.provider.service, person, tokenHash(state), sessionHash, now)
    return typeof row?.verifier === 'string' ? row.verifier : null
  }

  finish(identity: Attempt, tokens: ServiceTokens, now: number) {
    using db = openAuthDatabase(this.database)
    // A disconnect, logout, newer attempt or expired login invalidates the
    // claimed state even while the service is exchanging the code.
    const result = db
      .prepare(
        `INSERT INTO ${this.grants} (service, person, identity_hash, tokens, expires_at)
       SELECT a.service, a.person, ?, ?, ? FROM ${this.attempts} a
       JOIN web_sessions ON web_sessions.token_hash = a.session_hash
       WHERE a.service = ? AND a.person = ? AND a.state_hash = ? AND a.claimed = 1 AND a.expires_at > ? AND ${LOGIN_ENDS} > ?
         AND NOT EXISTS (SELECT 1 FROM service_syncs s WHERE s.service = a.service AND s.person = a.person
           AND s.lease LIKE '${LEAVING}%' AND s.running_until > ?)
       ON CONFLICT DO UPDATE SET identity_hash = excluded.identity_hash,
         tokens = excluded.tokens, expires_at = excluded.expires_at, refresh_until = 0`,
      )
      .run(
        tokenHash(identity.email),
        this.seal(identity, tokens),
        tokens.expiresAt,
        this.provider.service,
        identity.person,
        tokenHash(identity.state),
        now,
        now,
        now,
      )
    return result.changes === 1
  }

  forget({ person, state }: Attempt) {
    using db = openAuthDatabase(this.database)
    db.prepare(
      `DELETE FROM ${this.attempts} WHERE service = ? AND person = ? AND state_hash = ?`,
    ).run(this.provider.service, person, tokenHash(state))
  }

  /** Drops the Pessoa's attempts and grant; the tokens it held, for the app
   * to revoke at the service, or `null` without a grant. `forget` takes her
   * data out first, while the connection is `leaving`: no sync has it, and no
   * other one takes its place. No lock is kept meanwhile (#4884). */
  async disconnect(
    identity: ServiceIdentity,
    now: number,
    forget?: () => Promise<boolean>,
  ) {
    // With nothing to forget, all of it is done before the first wait: her
    // Conta may be on its way out (`push.ts`).
    if (!forget) return { tokens: this.drop(identity), forgotten: true }
    const lease = this.leave(identity, now)
    let forgotten: boolean
    try {
      forgotten = await forget()
    } catch (error) {
      // Still connected, and the next sync reads her whole list.
      this.endSync(identity, lease)
      throw error
    }
    return { tokens: this.drop(identity, lease), forgotten }
  }

  /** Takes the connection from whatever sync has it. A process that ends here
   * leaves her connected, for the next sync to read the whole list again once
   * the lease is over, or for her to disconnect again. */
  private leave({ person }: ServiceIdentity, now: number) {
    const { service } = this.provider
    const lease = LEAVING + randomBytes(16).toString('hex')
    using db = openAuthDatabase(this.database)
    this.atOnce(db, () => {
      db.prepare(
        `DELETE FROM ${this.attempts} WHERE service = ? AND person = ?`,
      ).run(service, person)
      db.prepare(
        'INSERT OR REPLACE INTO service_syncs (service, person, running_until, lease) VALUES (?, ?, ?, ?)',
      ).run(service, person, now + LEAVING_MS, lease)
    })
    return lease
  }

  /** The end of her grant; only by `lease`, when there is one, and it fails
   * when that one is over with her still connected. */
  private drop(identity: ServiceIdentity, lease?: string) {
    const { person, email } = identity
    const { service } = this.provider
    using db = openAuthDatabase(this.database)
    const row = this.atOnce(db, () => {
      if (lease === undefined)
        db.prepare(
          `DELETE FROM ${this.attempts} WHERE service = ? AND person = ?`,
        ).run(service, person)
      const dropped = db
        .prepare(
          `DELETE FROM ${this.grants} AS g WHERE service = ? AND person = ? AND identity_hash = ?
            AND (? IS NULL OR EXISTS (SELECT 1 FROM service_syncs s WHERE s.service = g.service AND s.person = g.person AND s.lease = ?))
          RETURNING tokens`,
        )
        .get(service, person, tokenHash(email), lease ?? null, lease ?? null)
      if (lease !== undefined)
        db.prepare(
          'DELETE FROM service_syncs WHERE service = ? AND person = ? AND lease = ?',
        ).run(service, person, lease)
      // Another run took the connection, and she still has it. One that another
      // press of hers ended is over all the same.
      if (
        !dropped &&
        lease !== undefined &&
        db
          .prepare(
            `SELECT 1 FROM ${this.grants} WHERE service = ? AND person = ? AND identity_hash = ?`,
          )
          .get(service, person, tokenHash(email))
      )
        throw new Error('another run took the connection')
      return dropped
    })
    return row?.tokens instanceof Uint8Array
      ? this.unseal(identity, Buffer.from(row.tokens))
      : null
  }

  /** One write transaction that ends before anything else runs: `step` never
   * waits. */
  private atOnce<A>(
    db: Pick<ReturnType<typeof openAuthDatabase>, 'exec'>,
    step: () => A,
  ) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const done = step()
      db.exec('COMMIT')
      return done
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  /** When her grant's token ends, or `null` without a grant. */
  expiry({ person, email }: ServiceIdentity) {
    using db = openAuthDatabase(this.database)
    const row = db
      .prepare(
        `SELECT expires_at FROM ${this.grants} WHERE service = ? AND person = ? AND identity_hash = ?`,
      )
      .get(this.provider.service, person, tokenHash(email))
    return row === undefined ? null : Number(row.expires_at)
  }

  /** Her access token, renewed by `refresh` when it is about to end, or when
   * it is still the one the service has just `refused`; without `refresh`, a
   * token that ended ends the grant. */
  async access(
    identity: ServiceIdentity,
    now: number,
    refresh: ((token: string) => Promise<ServiceTokens>) | null,
    refused?: string,
    leaseId?: string,
    writing = false,
  ): Promise<ServiceAccess> {
    const { person, email } = identity
    const { service, name } = this.provider
    using db = openAuthDatabase(this.database)
    const row = db
      .prepare(
        `SELECT tokens, expires_at FROM ${this.grants} g WHERE service = ? AND person = ? AND identity_hash = ?
          AND (? IS NULL OR EXISTS (SELECT 1 FROM service_syncs s WHERE s.service = g.service AND s.person = g.person AND s.lease = ? AND s.running_until > ?))`,
      )
      .get(
        service,
        person,
        tokenHash(email),
        leaseId ?? null,
        leaseId ?? null,
        now,
      )
    if (row === undefined) return null
    if (
      !(row.tokens instanceof Uint8Array) ||
      typeof row.expires_at !== 'number'
    )
      throw new Error(`Invalid ${name} grant`)
    const tokens = this.unseal(identity, Buffer.from(row.tokens))
    if (row.expires_at > now + 30_000 && tokens.access !== refused)
      return writing && !tokens.mediaWrite ? null : tokens.access

    // Refresh tokens are single-use, including across the blue/green
    // processes that share auth.sqlite. Claim with a bounded lease.
    const lease = now + 30_000
    const claimed = db
      .prepare(
        `UPDATE ${this.grants} SET refresh_until = ? WHERE service = ? AND person = ? AND tokens = ? AND refresh_until <= ?`,
      )
      .run(lease, service, person, row.tokens, now)
    if (claimed.changes !== 1) throw new Error(`${name} grant has changed`)
    try {
      let renewed: ServiceTokens
      try {
        if (refresh === null || tokens.refresh === null)
          throw new GrantRefused(name)
        renewed = await refresh(tokens.refresh)
      } catch (error) {
        if (!(error instanceof GrantRefused)) throw error
        // Revoked at the service: drop the grant, so the Pessoa is asked to
        // connect again once instead of failing on every send.
        const dropped = db
          .prepare(
            `DELETE FROM ${this.grants} WHERE service = ? AND person = ? AND tokens = ? AND refresh_until = ?`,
          )
          .run(service, person, row.tokens, lease)
        if (dropped.changes !== 1) throw new Error(`${name} grant has changed`)
        return ACCESS_REVOKED
      }
      // The old refresh token is spent: while the grant still holds it, the
      // new tokens are the only good ones, even if the lease ran out.
      const saved = db
        .prepare(
          `UPDATE ${this.grants} SET tokens = ?, expires_at = ?, refresh_until = 0 WHERE service = ? AND person = ? AND tokens = ?`,
        )
        .run(
          this.seal(identity, renewed),
          renewed.expiresAt,
          service,
          person,
          row.tokens,
        )
      return saved.changes === 1 && (!writing || renewed.mediaWrite)
        ? renewed.access
        : null
    } finally {
      db.prepare(
        `UPDATE ${this.grants} SET refresh_until = 0 WHERE service = ? AND person = ? AND tokens = ? AND refresh_until = ?`,
      ).run(service, person, row.tokens, lease)
    }
  }

  lastSync(
    { person, email }: ServiceIdentity,
    lease?: string,
  ): SyncRecord | null {
    using db = openAuthDatabase(this.database)
    const row = db
      .prepare(
        `SELECT s.* FROM service_syncs s
       JOIN ${this.grants} g ON g.service = s.service AND g.person = s.person
       WHERE s.service = ? AND s.person = ? AND g.identity_hash = ? AND (? IS NULL OR s.lease = ?)`,
      )
      .get(
        this.provider.service,
        person,
        tokenHash(email),
        lease ?? null,
        lease ?? null,
      )
    if (row === undefined) return null
    return {
      cursor: typeof row.cursor === 'string' ? row.cursor : null,
      syncedAt: typeof row.synced_at === 'number' ? row.synced_at : null,
      failure: typeof row.failure === 'string' ? row.failure : null,
      // Under a lease this stamp belongs to the current reader. The
      // previous attempt was checked atomically when taking the lease.
      ...(lease === undefined &&
        typeof row.tried_at === 'number' && {
          triedAt: row.tried_at,
        }),
      ...(typeof row.wait_until === 'number' && { waitUntil: row.wait_until }),
    }
  }

  /** Only over a grant: one that went while the sync ran leaves no record. */
  keepSync({ person, email }: ServiceIdentity, record: SyncRecord) {
    using db = openAuthDatabase(this.database)
    db.prepare(
      `INSERT INTO service_syncs (service, person, cursor, synced_at, failure, tried_at, wait_until)
       SELECT service, person, ?, ?, ?, ?, ? FROM ${this.grants}
       WHERE service = ? AND person = ? AND identity_hash = ?
       ON CONFLICT DO UPDATE SET cursor = excluded.cursor, synced_at = excluded.synced_at,
         failure = excluded.failure, tried_at = excluded.tried_at, wait_until = excluded.wait_until`,
    ).run(
      record.cursor,
      record.syncedAt,
      record.failure,
      record.triedAt ?? null,
      record.waitUntil ?? null,
      this.provider.service,
      person,
      tokenHash(email),
    )
  }

  /** Takes her one sync until `until`; null while another has it, in this
   * process or in the other image's, or without a grant. */
  startSync(
    { person, email }: ServiceIdentity,
    now: number,
    until: number,
    triedThrough?: number,
  ) {
    using db = openAuthDatabase(this.database)
    const lease = randomBytes(16).toString('hex')
    const result = db
      .prepare(
        `INSERT INTO service_syncs (service, person, running_until, lease, tried_at)
       SELECT service, person, ?, ?, ? FROM ${this.grants}
       WHERE service = ? AND person = ? AND identity_hash = ?
       ON CONFLICT DO UPDATE SET running_until = excluded.running_until, lease = excluded.lease, tried_at = excluded.tried_at
       WHERE running_until <= ?
         AND (? IS NULL OR tried_at IS NULL OR tried_at <= ?)`,
      )
      .run(
        until,
        lease,
        now,
        this.provider.service,
        person,
        tokenHash(email),
        now,
        triedThrough ?? null,
        triedThrough ?? null,
      )
    return result.changes === 1 ? lease : null
  }

  /** Puts `record` on hold beside the last one, for the data it goes with; null
   * without the lease, or while an earlier one is still to be settled. It goes
   * with the grant: gone, or replaced. */
  stageSync(
    identity: ServiceIdentity,
    lease: string,
    now: number,
    record: SyncRecord,
  ) {
    const { person, email } = identity
    const id = randomBytes(16).toString('hex')
    using db = openAuthDatabase(this.database)
    const { changes } = db
      .prepare(
        `UPDATE service_syncs SET staged = ?
        WHERE service = ? AND person = ? AND lease = ? AND running_until > ? AND staged IS NULL
        AND EXISTS (SELECT 1 FROM ${this.grants} g WHERE g.service = service_syncs.service
          AND g.person = service_syncs.person AND g.identity_hash = ?)`,
      )
      .run(
        JSON.stringify({ id, lease, record } satisfies Staged),
        this.provider.service,
        person,
        lease,
        now,
        tokenHash(email),
      )
    return changes === 1 ? this.onHold(identity, lease, id) : null
  }

  /** The record on hold that a run before `lease` left. */
  stagedSync(identity: ServiceIdentity, lease: string) {
    using db = openAuthDatabase(this.database)
    const staged = this.stagedUnder(db, identity, lease)
    return staged && this.onHold(identity, lease, staged.id)
  }

  private stagedUnder(
    db: Pick<ReturnType<typeof openAuthDatabase>, 'prepare'>,
    { person }: ServiceIdentity,
    lease: string,
  ) {
    const row = db
      .prepare(
        'SELECT staged FROM service_syncs WHERE service = ? AND person = ? AND lease = ?',
      )
      .get(this.provider.service, person, lease)
    return typeof row?.staged === 'string'
      ? (JSON.parse(row.staged) as Staged)
      : null
  }

  private onHold(
    identity: ServiceIdentity,
    lease: string,
    id: string,
  ): StagedSync {
    return Object.assign(
      (commit: boolean) => this.settle(identity, lease, id, commit),
      { id, held: () => this.lastSync(identity, lease) !== null },
    )
  }

  /** Makes the record on hold the last one, or drops it. */
  private settle(
    identity: ServiceIdentity,
    lease: string,
    id: string,
    commit: boolean,
  ) {
    const key = [this.provider.service, identity.person, lease] as const
    using db = openAuthDatabase(this.database)
    return this.atOnce(db, () => {
      const staged = this.stagedUnder(db, identity, lease)
      if (staged?.id !== id) return false
      const { record } = staged
      if (commit)
        db.prepare(
          'UPDATE service_syncs SET cursor = ?, synced_at = ?, failure = ?, wait_until = ? WHERE service = ? AND person = ? AND lease = ?',
        ).run(
          record.cursor,
          record.syncedAt,
          record.failure,
          record.waitUntil ?? null,
          ...key,
        )
      // The stamp of a run after it is newer.
      if (commit && staged.lease === lease)
        db.prepare(
          'UPDATE service_syncs SET tried_at = ? WHERE service = ? AND person = ? AND lease = ?',
        ).run(record.triedAt ?? null, ...key)
      db.prepare(
        'UPDATE service_syncs SET staged = NULL WHERE service = ? AND person = ? AND lease = ?',
      ).run(...key)
      return true
    })
  }

  endSync({ person }: ServiceIdentity, lease: string) {
    using db = openAuthDatabase(this.database)
    db.prepare(
      'UPDATE service_syncs SET running_until = 0, lease = NULL WHERE service = ? AND person = ? AND lease = ?',
    ).run(this.provider.service, person, lease)
  }

  syncing({ person }: ServiceIdentity, now: number): boolean {
    using db = openAuthDatabase(this.database)
    return (
      db
        .prepare(
          'SELECT 1 FROM service_syncs WHERE service = ? AND person = ? AND running_until > ?',
        )
        .get(this.provider.service, person, now) !== undefined
    )
  }

  private aad({ person, email }: ServiceIdentity) {
    const { service } = this.provider
    return Buffer.from(
      JSON.stringify(
        service === 'trakt' ? [person, email] : [service, person, email],
      ),
    )
  }

  private seal(identity: ServiceIdentity, tokens: ServiceTokens) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(this.aad(identity))
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(tokens)),
      cipher.final(),
    ])
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted])
  }

  private unseal(identity: ServiceIdentity, sealed: Buffer): ServiceTokens {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      sealed.subarray(0, 12),
    )
    decipher.setAAD(this.aad(identity))
    decipher.setAuthTag(sealed.subarray(12, 28))
    const decrypted = Buffer.concat([
      decipher.update(sealed.subarray(28)),
      decipher.final(),
    ])
    return JSON.parse(decrypted.toString('utf8')) as ServiceTokens
  }
}

/** Every row of a Pessoa who deleted her Conta, whatever the service and
 * whether it is on; the sync records go with their grants. */
export function forgetServices(
  db: Pick<ReturnType<typeof openAuthDatabase>, 'prepare'>,
  person: string,
) {
  for (const table of [
    'trakt_attempts',
    'trakt_grants',
    'service_attempts',
    'service_grants',
    // With its grant already; one whose grant went first may still be here.
    'service_syncs',
  ])
    db.prepare(`DELETE FROM ${table} WHERE person = ?`).run(person)
}

/** Back to a page; its own, as `auth.ts` builds its answers. */
const seeOther = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })

/** The `error` code of an OAuth error answer (`invalid_grant`,
 * `invalid_client`...), when it is one: a short word, safe to log. */
async function oauthError(response: Response) {
  try {
    const body: unknown = await response.json()
    const error =
      body && typeof body === 'object'
        ? (body as { error?: unknown }).error
        : null
    return typeof error === 'string' && /^[a-z_]{1,40}$/.test(error)
      ? error
      : null
  } catch {
    // Not JSON: the status alone says what happened.
    return null
  }
}

/** A text that is there. */
const given = (value: unknown) =>
  typeof value === 'string' && value ? value : null

/** Why it failed, safe to log: our own fixed messages, or the kind of what
 * `fetch` threw, whose message may have an address. */
const failureOf = (error: unknown): string => {
  if (!(error instanceof Error)) return 'unknown error'
  if (error.name === 'TimeoutError') return 'timed out'
  if (error.name === 'AbortError') return 'aborted'
  // Its message quotes the answer, tokens and all.
  if (error instanceof SyntaxError) return 'the answer is not JSON'
  const code = (error.cause as { code?: unknown } | undefined)?.code
  return typeof code === 'string' && /^[A-Z_]{1,40}$/.test(code)
    ? code
    : error.message
}

export type ServiceOptions = {
  origin: string
  clientId: string
  clientSecret?: string
  tokenKey: Buffer
  databasePath: string
  fetch?: typeof fetch
  now?: () => number
}

/** One service, with its logins. */
export class ConnectedService {
  private readonly store: ServiceStore
  private readonly redirectUri: string
  private readonly fetch: typeof fetch
  private readonly now: () => number

  constructor(
    private readonly provider: ServiceProvider,
    private readonly options: ServiceOptions,
  ) {
    this.store = new ServiceStore(
      provider,
      options.databasePath,
      options.tokenKey,
    )
    this.redirectUri = `${options.origin}${callbackPath(provider.service)}`
    this.fetch = options.fetch ?? fetch
    this.now = options.now ?? Date.now
  }

  /** An account's number there, under the key of the tokens. */
  signed(account: string) {
    return createHmac('sha256', this.options.tokenKey)
      .update(`service-account:v1 ${this.provider.service} ${account}`)
      .digest('base64url')
      .slice(0, 22)
  }

  connected(identity: ServiceIdentity) {
    return this.store.expiry(identity) !== null
  }

  /** When she has to connect again (milliseconds), for a service that does not
   * renew its tokens; null for one that does, or without a connection. */
  endsAt(identity: ServiceIdentity) {
    return this.provider.refreshes ? null : this.store.expiry(identity)
  }

  async accessToken(
    identity: ServiceIdentity,
    signal: AbortSignal,
    refused?: string,
    lease?: string,
    writing = false,
  ) {
    try {
      return await this.store.access(
        identity,
        this.now(),
        this.provider.refreshes
          ? (refresh_token) =>
              this.exchange(
                { grant_type: 'refresh_token', refresh_token },
                signal,
              )
          : null,
        refused,
        lease,
        writing,
      )
    } catch (error) {
      console.warn(`${this.provider.name} access failed: ${failureOf(error)}`)
      throw error
    }
  }

  lastSync(identity: ServiceIdentity, lease?: string) {
    return this.store.lastSync(identity, lease)
  }

  keepSync(identity: ServiceIdentity, record: SyncRecord) {
    this.store.keepSync(identity, record)
  }

  startSync(identity: ServiceIdentity, forMs: number, triedThrough?: number) {
    const now = this.now()
    return this.store.startSync(identity, now, now + forMs, triedThrough)
  }

  stageSync(identity: ServiceIdentity, lease: string, record: SyncRecord) {
    return this.store.stageSync(identity, lease, this.now(), record)
  }

  stagedSync(identity: ServiceIdentity, lease: string) {
    return this.store.stagedSync(identity, lease)
  }

  endSync(identity: ServiceIdentity, lease: string) {
    this.store.endSync(identity, lease)
  }

  /** Whether her list is being read now. */
  syncing(identity: ServiceIdentity) {
    return this.store.syncing(identity, this.now())
  }

  /** Drops her connection here and revokes the token at the service. */
  async disconnect(identity: ServiceIdentity, forget?: () => Promise<boolean>) {
    const { tokens, forgotten } = await this.store.disconnect(
      identity,
      this.now(),
      forget,
    )
    if (tokens) await this.revoke(tokens.access)
    return forgotten
  }

  /** The connect, the way back and the disconnect. Without a `visitor`
   * nothing happens and she goes to the page: whoever may not connect is
   * refused by giving none. */
  async handle(
    request: Request,
    visitor: ServiceVisitor | null,
    forget?: () => Promise<boolean>,
  ) {
    const { service, name } = this.provider
    const page = servicePath(service)
    const url = new URL(request.url)
    if (!visitor) return seeOther(page)
    const leaves = url.pathname === disconnectPath(service)
    try {
      const { authorize } = this.provider
      if (
        url.pathname === callbackPath(service) &&
        request.method === 'GET' &&
        authorize !== 'password'
      )
        return await this.complete(url, visitor, authorize)
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (request.headers.get('origin') !== this.options.origin)
        return new Response('Origem recusada', { status: 403 })
      if (leaves) {
        const forgotten = await this.disconnect(visitor, forget)
        return seeOther(
          forgotten ? page : servicePath(service, { erro: 'apagar' }),
        )
      }
      const form = await request.formData()
      if (form.get('consentir') !== 'sim')
        return seeOther(servicePath(service, { erro: 'consentimento' }))
      return authorize === 'password'
        ? await this.signIn(visitor, form)
        : seeOther(this.begin(visitor, authorize))
    } catch (error) {
      const what = leaves ? 'disconnect' : 'connection'
      console.warn(`${name} ${what} failed: ${failureOf(error)}`)
      return leaves
        ? seeOther(servicePath(service, { erro: 'falha' }))
        : this.failed()
    }
  }

  private failed(erro: ServiceError = 'servico') {
    return seeOther(servicePath(this.provider.service, { erro }))
  }

  /** Trades her password there for tokens. It is in this form and in one
   * request to the service, and nowhere else: a failure is not tried again,
   * and says nothing of what she typed. */
  private async signIn(visitor: ServiceVisitor, form: FormData) {
    const { service, name } = this.provider
    const username = given(form.get('usuario'))?.trim()
    const password = given(form.get('senha'))
    if (
      !username ||
      !password ||
      username.length > LONGEST ||
      password.length > LONGEST
    )
      return this.failed('dados')
    const now = this.now()
    const her = `${service} ${visitor.person}`
    if (TRIES.waiting(her, now)) return this.failed('tentativas')
    // Not of her own doing, and over in a minute.
    if (ALL_TRIES.waiting(service, now)) return this.failed('fila')
    // Before the answer, so that several at once count too.
    TRIES.wrong(her, now)
    ALL_TRIES.wrong(service, now)
    const attempt = {
      ...visitor,
      state: randomBytes(32).toString('base64url'),
    }
    this.store.begin(attempt, '', now)
    this.store.claim(attempt, now)
    try {
      const tokens = await this.exchange({
        grant_type: 'password',
        username,
        password,
      })
      return this.kept(attempt, tokens)
    } catch (error) {
      if (error instanceof LoginRefused) return this.failed(error.why)
      console.warn(`${name} connection failed: ${failureOf(error)}`)
      return this.failed('indisponivel')
    } finally {
      this.store.forget(attempt)
    }
  }

  private kept(attempt: Attempt, tokens: ServiceTokens) {
    if (this.store.finish(attempt, tokens, this.now()))
      return seeOther(servicePath(this.provider.service))
    console.warn(
      `${this.provider.name} connection not kept: the login or attempt changed`,
    )
    return this.failed()
  }

  /** Starts an attempt: the service's address that asks for her yes. */
  private begin(visitor: ServiceVisitor, { url, params, pkce }: AuthorizePage) {
    const state = randomBytes(32).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    this.store.begin({ ...visitor, state }, verifier, this.now())
    const authorize = new URL(url)
    authorize.search = new URLSearchParams({
      client_id: this.options.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      ...params,
      state,
      ...(pkce !== null && {
        code_challenge: pkce === 'S256' ? tokenHash(verifier) : verifier,
        code_challenge_method: pkce,
      }),
    }).toString()
    return authorize.href
  }

  private async complete(
    url: URL,
    visitor: ServiceVisitor,
    { issuer, pkce }: AuthorizePage,
  ) {
    if (issuer !== undefined && url.searchParams.get('iss') !== issuer) {
      console.warn(`${this.provider.name} connection failed: another issuer`)
      return this.failed()
    }
    const state = url.searchParams.get('state')
    const code = url.searchParams.get('code')
    if (!state || !code) return this.failed()
    const attempt = { ...visitor, state }
    const verifier = this.store.claim(attempt, this.now())
    if (verifier === null) return this.failed()
    try {
      const tokens = await this.exchange({
        grant_type: 'authorization_code',
        code,
        ...(pkce !== null && { code_verifier: verifier }),
      })
      return this.kept(attempt, tokens)
    } finally {
      this.store.forget(attempt)
    }
  }

  /** Best effort: the local grant is already gone, so a service that does not
   * answer changes nothing for the Pessoa. */
  private async revoke(access: string) {
    const request = this.provider.revoke?.(access, this.options)
    if (request === undefined) return
    const [url, init] = request
    try {
      const { ok, status } = await this.fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
      })
      if (!ok)
        console.warn(`${this.provider.name} revoke failed: HTTP ${status}`)
    } catch (error) {
      // The tokens expire on their own.
      console.warn(`${this.provider.name} revoke failed: ${failureOf(error)}`)
    }
  }

  private async exchange(
    grant: OAuthGrant,
    signal?: AbortSignal,
  ): Promise<ServiceTokens> {
    const timeout = AbortSignal.timeout(10_000)
    const [url, init] = this.provider.token(grant, {
      ...this.options,
      redirectUri: this.redirectUri,
    })
    const response = await this.fetch(url, {
      ...init,
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    if (!response.ok) throw await this.exchangeError(grant, response)
    return this.tokensOf(grant, await response.json())
  }

  /** What a refused exchange throws, its status and OAuth code logged: never a
   * token or the body. */
  private async exchangeError(grant: OAuthGrant, response: Response) {
    const { name } = this.provider
    const error = await oauthError(response)
    console.warn(
      `${name} OAuth ${grant.grant_type} failed: HTTP ${response.status}${error ? ` ${error}` : ''}`,
    )
    if (grant.grant_type === 'password') {
      if (response.status === 429) return new LoginRefused(name, 'fila')
      if (error === 'invalid_grant') return new LoginRefused(name, 'senha')
    }
    return grant.grant_type === 'refresh_token' &&
      (response.status === 400 || response.status === 401) &&
      (error === 'invalid_grant' ||
        (error !== null && this.provider.refusals?.includes(error)))
      ? new GrantRefused(name)
      : new Error(`${name} OAuth exchange failed`)
  }

  private tokensOf(grant: OAuthGrant, body: unknown): ServiceTokens {
    const { name, refreshes } = this.provider
    if (!body || typeof body !== 'object')
      throw new Error(`Invalid ${name} OAuth response`)
    const { access_token, refresh_token, expires_in, scope } = body as Record<
      string,
      unknown
    >
    const access = given(access_token)
    const now = this.now()
    const expiresAt =
      Number.isSafeInteger(expires_in) && Number(expires_in) > 0
        ? now + Number(expires_in) * 1000
        : expires_in === undefined && access !== null
          ? this.provider.endOf?.(access, now)
          : undefined
    const refresh = refreshes ? given(refresh_token) : null
    if (
      access === null ||
      (refreshes && refresh === null) ||
      expiresAt === undefined
    ) {
      // The field names only, never their values.
      console.warn(
        `${name} OAuth ${grant.grant_type} answer is incomplete: ${Object.keys(body).join(', ')}`,
      )
      throw new Error(`Invalid ${name} OAuth response`)
    }
    return {
      access,
      refresh,
      ...(typeof scope === 'string' &&
        scope.split(/\s+/).includes('media:write') && { mediaWrite: true }),
      expiresAt,
    }
  }
}

/** Whether the Dono turned the service off (`FILMES_CONNECTIONS_OFF`): then
 * it has no screen, no read and no send, whatever else is set. */
export const serviceOff = (service: ServiceId, env: Env = serverEnv()) =>
  serviceNames(env.FILMES_CONNECTIONS_OFF).includes(service)

/** What the service's logins need, or null when it is off or some of it is
 * not set. */
export function serviceOptions(
  provider: ServiceProvider,
  env: Env,
): ServiceOptions | null {
  const { APP_ORIGIN: origin, FILMES_TRAKT_TOKEN_KEY, AUTH_DATABASE_PATH } = env
  if (serviceOff(provider.service, env)) return null
  if (
    !origin?.startsWith('https://') &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '')
  )
    return null
  const app = provider.app(env)
  if (!origin || !app || !FILMES_TRAKT_TOKEN_KEY) return null
  const tokenKey = Buffer.from(FILMES_TRAKT_TOKEN_KEY, 'base64')
  if (tokenKey.length !== 32) return null
  return { origin, ...app, tokenKey, databasePath: AUTH_DATABASE_PATH }
}

/** The service as the engine gets it: each Pessoa by her slug, found through
 * `directory` (the engine itself, given lazily: the engine is built with
 * this). */
export function engineConnection(
  clientId: string,
  service: ConnectedService,
  directory: () => PeopleDirectory,
): ServiceConnection {
  const of = async <A>(
    slug: string,
    without: A,
    ask: (identity: ServiceIdentity) => A | Promise<A>,
  ) => {
    const identity = await directory().bySlug(slug)
    return identity ? ask(identity) : without
  }
  return {
    clientId,
    // Her yes is to all of it, on every service (#4196).
    sendsAll: true,
    writeToken: (slug, signal, refused, lease) =>
      of<ServiceAccess>(slug, null, (identity) =>
        service.accessToken(identity, signal, refused, lease, true),
      ),
    accessToken: (slug, signal, refused, lease) =>
      of<ServiceAccess>(slug, null, (identity) =>
        service.accessToken(identity, signal, refused, lease),
      ),
    connected: (slug) =>
      of(slug, false, (identity) => service.connected(identity)),
    lastSync: (slug, lease) =>
      of<SyncRecord | null>(slug, null, (identity) =>
        service.lastSync(identity, lease),
      ),
    keepSync: (slug, record) =>
      of<void>(slug, undefined, (identity) =>
        service.keepSync(identity, record),
      ),
    startSync: (slug, forMs, triedThrough) =>
      of<string | null>(slug, null, (identity) =>
        service.startSync(identity, forMs, triedThrough),
      ),
    stageSync: (slug, lease, record) =>
      of<StagedSync | null>(slug, null, (identity) =>
        service.stageSync(identity, lease, record),
      ),
    stagedSync: (slug, lease) =>
      of<StagedSync | null>(slug, null, (identity) =>
        service.stagedSync(identity, lease),
      ),
    endSync: (slug, lease) =>
      of<void>(slug, undefined, (identity) => service.endSync(identity, lease)),
    signed: (account) => service.signed(account),
  }
}
