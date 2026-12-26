import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { TRAKT_REVOKED, type TraktConnection } from '@filmes/engine'
import { LOGIN_ENDS, openAuthDatabase, tokenHash } from './server-env'
import {
  TRAKT_PATH as PAGE,
  TRAKT_DISCONNECT as DISCONNECT,
} from '#/content/gallery-search'
import type { PeopleDirectory } from './people-directory'
import { serverEnv } from './server-env'

interface TraktTokens {
  readonly access: string
  readonly refresh: string
  readonly expiresAt: number
}

export interface TraktIdentity {
  readonly person: string
  readonly email: string
}

interface Attempt extends TraktIdentity {
  readonly sessionHash: string
  readonly state: string
}

/** Trakt refused the refresh token (`invalid_grant`): revoked on trakt.tv,
 * or spent. The grant cannot be renewed any more. */
class TraktGrantRefused extends Error {
  constructor() {
    super('Trakt refused the refresh token')
  }
}

const aad = ({ person, email }: TraktIdentity) =>
  Buffer.from(JSON.stringify([person, email]))

/** OAuth material stays in the VPS's auth database. The environment key is
 * separate from the database, and the ciphertext is bound to its Pessoa. */
class TraktStore {
  constructor(
    private readonly database: string,
    private readonly key: Buffer,
  ) {}

  begin(identity: Attempt, verifier: string, now: number) {
    using db = openAuthDatabase(this.database)
    db.prepare('DELETE FROM trakt_attempts WHERE expires_at <= ?').run(now)
    db.prepare(
      'INSERT OR REPLACE INTO trakt_attempts (person, state_hash, session_hash, verifier, expires_at) VALUES (?, ?, ?, ?, ?)',
    ).run(
      identity.person,
      tokenHash(identity.state),
      identity.sessionHash,
      verifier,
      now + 600_000,
    )
  }

  claim({ person, state, sessionHash }: Attempt, now: number) {
    using db = openAuthDatabase(this.database)
    const row = db
      .prepare(
        `UPDATE trakt_attempts SET claimed = 1
       WHERE person = ? AND state_hash = ? AND session_hash = ? AND expires_at > ? AND claimed = 0
       RETURNING verifier`,
      )
      .get(person, tokenHash(state), sessionHash, now)
    return typeof row?.verifier === 'string' ? row.verifier : null
  }

  finish(identity: Attempt, tokens: TraktTokens, now: number) {
    using db = openAuthDatabase(this.database)
    // A disconnect, logout, newer attempt or expired login invalidates the
    // claimed state even while Trakt is exchanging the code.
    const result = db
      .prepare(
        `INSERT INTO trakt_grants (person, identity_hash, tokens, expires_at)
       SELECT a.person, ?, ?, ? FROM trakt_attempts a
       JOIN web_sessions ON web_sessions.token_hash = a.session_hash
       WHERE a.person = ? AND a.state_hash = ? AND a.claimed = 1 AND a.expires_at > ? AND ${LOGIN_ENDS} > ?
       ON CONFLICT(person) DO UPDATE SET identity_hash = excluded.identity_hash,
         tokens = excluded.tokens, expires_at = excluded.expires_at, refresh_until = 0`,
      )
      .run(
        tokenHash(identity.email),
        this.seal(identity, tokens),
        tokens.expiresAt,
        identity.person,
        tokenHash(identity.state),
        now,
        now,
      )
    return result.changes === 1
  }

  forget({ person, state }: Attempt) {
    using db = openAuthDatabase(this.database)
    db.prepare(
      'DELETE FROM trakt_attempts WHERE person = ? AND state_hash = ?',
    ).run(person, tokenHash(state))
  }

  /** Drops the Pessoa's attempts and grant; the tokens it held, for the
   * app to revoke on Trakt, or `null` without a grant. */
  disconnect(identity: TraktIdentity): TraktTokens | null {
    const { person, email } = identity
    using db = openAuthDatabase(this.database)
    db.exec('BEGIN IMMEDIATE')
    let row: Record<string, unknown> | undefined
    try {
      db.prepare('DELETE FROM trakt_attempts WHERE person = ?').run(person)
      row = db
        .prepare(
          'DELETE FROM trakt_grants WHERE person = ? AND identity_hash = ? RETURNING tokens',
        )
        .get(person, tokenHash(email))
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return row?.tokens instanceof Uint8Array
      ? this.unseal(identity, Buffer.from(row.tokens))
      : null
  }

  connected({ person, email }: TraktIdentity) {
    using db = openAuthDatabase(this.database)
    return (
      db
        .prepare(
          'SELECT 1 FROM trakt_grants WHERE person = ? AND identity_hash = ?',
        )
        .get(person, tokenHash(email)) !== undefined
    )
  }

  async access(
    identity: TraktIdentity,
    now: number,
    refresh: (token: string) => Promise<TraktTokens>,
  ) {
    const { person, email } = identity
    const identityHash = tokenHash(email)
    using db = openAuthDatabase(this.database)
    const row = db
      .prepare(
        'SELECT tokens, expires_at FROM trakt_grants WHERE person = ? AND identity_hash = ?',
      )
      .get(person, identityHash)
    if (row === undefined) return null
    if (
      !(row.tokens instanceof Uint8Array) ||
      typeof row.expires_at !== 'number'
    )
      throw new Error('Invalid Trakt grant')
    const tokens = this.unseal(identity, Buffer.from(row.tokens))
    if (row.expires_at > now + 30_000) return tokens.access

    // Refresh tokens are single-use, including across the blue/green
    // processes that share auth.sqlite. Claim with a bounded lease.
    const lease = now + 30_000
    const claimed = db
      .prepare(
        'UPDATE trakt_grants SET refresh_until = ? WHERE person = ? AND tokens = ? AND refresh_until <= ?',
      )
      .run(lease, person, row.tokens, now)
    if (claimed.changes !== 1) throw new Error('Trakt grant has changed')
    try {
      let renewed: TraktTokens
      try {
        renewed = await refresh(tokens.refresh)
      } catch (error) {
        if (!(error instanceof TraktGrantRefused)) throw error
        // Revoked on trakt.tv: drop the grant, so the Pessoa is asked to
        // connect again once instead of failing on every Feedback.
        const dropped = db
          .prepare(
            'DELETE FROM trakt_grants WHERE person = ? AND tokens = ? AND refresh_until = ?',
          )
          .run(person, row.tokens, lease)
        if (dropped.changes !== 1) throw new Error('Trakt grant has changed')
        return TRAKT_REVOKED
      }
      // The old refresh token is spent: while the grant still holds it, the
      // new tokens are the only good ones, even if the lease ran out.
      const saved = db
        .prepare(
          'UPDATE trakt_grants SET tokens = ?, expires_at = ?, refresh_until = 0 WHERE person = ? AND tokens = ?',
        )
        .run(
          this.seal(identity, renewed),
          renewed.expiresAt,
          person,
          row.tokens,
        )
      return saved.changes === 1 ? renewed.access : null
    } finally {
      db.prepare(
        'UPDATE trakt_grants SET refresh_until = 0 WHERE person = ? AND tokens = ? AND refresh_until = ?',
      ).run(person, row.tokens, lease)
    }
  }

  private seal(identity: TraktIdentity, tokens: TraktTokens) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(aad(identity))
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(tokens)),
      cipher.final(),
    ])
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted])
  }

  private unseal(identity: TraktIdentity, sealed: Buffer): TraktTokens {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      sealed.subarray(0, 12),
    )
    decipher.setAAD(aad(identity))
    decipher.setAuthTag(sealed.subarray(12, 28))
    const decrypted = Buffer.concat([
      decipher.update(sealed.subarray(28)),
      decipher.final(),
    ])
    return JSON.parse(decrypted.toString('utf8')) as TraktTokens
  }
}

export const CALLBACK = '/trakt/retorno'
/** Trakt's Cloudflare answers 403 to fetch's default `node` User-Agent; the
 * engine's Trakt calls send the same `filmes`. */
const TRAKT_HEADERS = {
  'content-type': 'application/json',
  'user-agent': 'filmes',
}

/** Trakt's answer to a refresh token it no longer takes. */
const refused = async (response: Response) => {
  if (response.status !== 400 && response.status !== 401) return false
  const body: unknown = await response.json().catch(() => null)
  return (
    !!body &&
    typeof body === 'object' &&
    (body as Record<string, unknown>).error === 'invalid_grant'
  )
}

/** Back to a page; its own, as `auth.ts` builds its answers. */
const seeOther = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })

type TraktOptions = {
  origin: string
  clientId: string
  tokenKey: Buffer
  databasePath: string
  fetch?: typeof fetch
  now?: () => number
}

export class Trakt {
  private readonly store: TraktStore
  private readonly redirectUri: string
  private readonly fetch: typeof fetch
  private readonly now: () => number

  constructor(private readonly options: TraktOptions) {
    this.store = new TraktStore(options.databasePath, options.tokenKey)
    this.redirectUri = `${options.origin}${CALLBACK}`
    this.fetch = options.fetch ?? fetch
    this.now = options.now ?? Date.now
  }

  connected(identity: TraktIdentity) {
    return this.store.connected(identity)
  }

  accessToken(identity: TraktIdentity, signal: AbortSignal) {
    return this.store.access(identity, this.now(), (refresh_token) =>
      this.exchange({ grant_type: 'refresh_token', refresh_token }, signal),
    )
  }

  /** Drops her connection here and revokes the token on Trakt. */
  async disconnect(identity: TraktIdentity) {
    const tokens = this.store.disconnect(identity)
    if (tokens) await this.revoke(tokens.access)
  }

  async handle(
    request: Request,
    identity: (TraktIdentity & { sessionHash: string }) | null,
  ) {
    const url = new URL(request.url)
    if (!identity) return seeOther(PAGE)
    try {
      if (url.pathname === CALLBACK && request.method === 'GET')
        return await this.complete(url, identity)
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (request.headers.get('origin') !== this.options.origin)
        return new Response('Origem recusada', { status: 403 })
      if (url.pathname === DISCONNECT) {
        await this.disconnect(identity)
        return seeOther(PAGE)
      }
      const form = await request.formData()
      if (form.get('consentir') !== 'sim')
        return seeOther(`${PAGE}?erro=consentimento`)
      const state = randomBytes(32).toString('base64url')
      const verifier = randomBytes(32).toString('base64url')
      this.store.begin({ ...identity, state }, verifier, this.now())
      const authorize = new URL('https://auth.trakt.tv/oauth/authorize')
      authorize.search = new URLSearchParams({
        client_id: this.options.clientId,
        redirect_uri: this.redirectUri,
        response_type: 'code',
        prompt: 'login',
        state,
        code_challenge: tokenHash(verifier),
        code_challenge_method: 'S256',
      }).toString()
      return seeOther(authorize.href)
    } catch (error) {
      // Our own fixed messages, or fetch's ("fetch failed", a timeout).
      console.warn(
        `Trakt connection failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      )
      return seeOther(`${PAGE}?erro=trakt`)
    }
  }

  private async complete(
    url: URL,
    identity: TraktIdentity & { sessionHash: string },
  ) {
    const state = url.searchParams.get('state')
    const code = url.searchParams.get('code')
    if (!state || !code) return seeOther(`${PAGE}?erro=trakt`)
    const attempt = { ...identity, state }
    const verifier = this.store.claim(attempt, this.now())
    if (verifier === null) return seeOther(`${PAGE}?erro=trakt`)
    try {
      const tokens = await this.exchange({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
      })
      if (this.store.finish(attempt, tokens, this.now())) return seeOther(PAGE)
      console.warn('Trakt connection not kept: the login or attempt changed')
      return seeOther(`${PAGE}?erro=trakt`)
    } finally {
      this.store.forget(attempt)
    }
  }

  /** Best effort: the local grant is already gone, so a Trakt that does not
   * answer changes nothing for the Pessoa. */
  private async revoke(token: string) {
    try {
      await this.fetch('https://api.trakt.tv/oauth/revoke', {
        method: 'POST',
        headers: TRAKT_HEADERS,
        redirect: 'error',
        signal: AbortSignal.timeout(5_000),
        body: JSON.stringify({ token, client_id: this.options.clientId }),
      })
    } catch {
      // Ignored: the tokens expire on their own.
    }
  }

  private async exchange(
    grant: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<TraktTokens> {
    const timeout = AbortSignal.timeout(10_000)
    const response = await this.fetch('https://auth.trakt.tv/oauth/token', {
      method: 'POST',
      headers: TRAKT_HEADERS,
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      body: JSON.stringify({
        ...grant,
        client_id: this.options.clientId,
        redirect_uri: this.redirectUri,
      }),
    })
    if (!response.ok) {
      const error = await oauthError(response.clone())
      // The status and OAuth error code only: never a token or the body.
      console.warn(
        `Trakt OAuth ${grant.grant_type} failed: HTTP ${response.status}${error ? ` ${error}` : ''}`,
      )
      if (grant.grant_type === 'refresh_token' && (await refused(response)))
        throw new TraktGrantRefused()
      throw new Error('Trakt OAuth exchange failed')
    }
    const body: unknown = await response.json()
    if (!body || typeof body !== 'object')
      throw new Error('Invalid Trakt OAuth response')
    const { access_token, refresh_token, expires_in } = body as Record<
      string,
      unknown
    >
    if (
      typeof access_token !== 'string' ||
      !access_token ||
      typeof refresh_token !== 'string' ||
      !refresh_token ||
      typeof expires_in !== 'number' ||
      !Number.isSafeInteger(expires_in) ||
      expires_in <= 0
    ) {
      // The field names only, never their values.
      console.warn(
        `Trakt OAuth ${grant.grant_type} answer is incomplete: ${Object.keys(body).join(', ')}`,
      )
      throw new Error('Invalid Trakt OAuth response')
    }
    return {
      access: access_token,
      refresh: refresh_token,
      expiresAt: this.now() + expires_in * 1000,
    }
  }
}

export function traktOptions(
  env: ReturnType<typeof serverEnv>,
): TraktOptions | null {
  const {
    APP_ORIGIN: origin,
    FILMES_TRAKT_CLIENT_ID: clientId,
    FILMES_TRAKT_TOKEN_KEY,
    AUTH_DATABASE_PATH,
  } = env
  if (
    !origin?.startsWith('https://') &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '')
  )
    return null
  if (!origin || !clientId || !FILMES_TRAKT_TOKEN_KEY) return null
  const tokenKey = Buffer.from(FILMES_TRAKT_TOKEN_KEY, 'base64')
  if (tokenKey.length !== 32) return null
  return {
    origin,
    clientId,
    tokenKey,
    databasePath: AUTH_DATABASE_PATH,
  }
}

/** The engine's Trakt (#269): the client id, and each Pessoa's token by her
 * slug, found through `directory` (the engine itself, given lazily: the
 * engine is built with this connection). */
export function traktConnection(
  variables: NodeJS.ProcessEnv,
  directory: () => PeopleDirectory,
): TraktConnection | undefined {
  const env = serverEnv(variables)
  const options = traktOptions(env)
  // The client id alone reads public profiles by username (#269).
  if (!options)
    return env.FILMES_TRAKT_CLIENT_ID
      ? { clientId: env.FILMES_TRAKT_CLIENT_ID, accessToken: async () => null }
      : undefined
  const trakt = new Trakt(options)
  return {
    clientId: options.clientId,
    async accessToken(slug, signal) {
      const identity = await directory().bySlug(slug)
      return identity ? trakt.accessToken(identity, signal) : null
    },
    async connected(slug) {
      const identity = await directory().bySlug(slug)
      return identity ? trakt.connected(identity) : false
    },
  }
}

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
    return null
  }
}
