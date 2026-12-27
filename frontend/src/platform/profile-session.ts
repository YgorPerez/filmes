import {
  PIN_PROOF_MS,
  openProfile,
  profileInUse,
  type Engine,
  type OpenedProfile,
  type Outcome,
} from '@filmes/engine'
import { randomBytes } from 'node:crypto'
import type { Owner } from './owners'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import {
  BORROWED_PROFILE,
  CHOOSE_PROFILE,
  OTHER_PROFILE,
} from '#/content/profile-reasons'
import {
  type AuthDatabase,
  LOGIN_ENDS,
  noteRefusal,
  tokenHash,
} from './server-env'

// Whose profile a signed-in browser has open (#3676, spec #3671), kept with its session in `auth.sqlite`. A session
// with none is in its own Conta's. The cookie of the session names nobody; a profile with a PIN also needs the proof
// of having typed it, a second cookie that ends with the browser, and closes after `PIN_PROOF_MS` all the same, since a
// browser that brings its tabs back keeps such cookies.
//
// Only `Auth.profileSession` reads this. Server only.

/** Who signed in, and whose profile is in use. `none`: no login, and no
 * profile open on a Casa's browser. `choose`: the profile that was open is
 * closed, and nobody's is until she picks. */
export type ProfileSession =
  | { readonly state: 'none' }
  | { readonly state: 'choose'; readonly signed: SignedConta }
  | {
      readonly state: 'active'
      /** Null on a browser that entered with the Casa's password (#3679):
       * nobody signed in, and the profile is always `borrowed`. */
      readonly signed: SignedConta | null
      /** Whose pages these are, and who writes. */
      readonly actor: Owner
      /** The actor is not who signed in. */
      readonly borrowed: boolean
      /** The Casa a borrowed profile was opened in. */
      readonly household: string | null
    }

/** The Conta that did the Google sign-in. */
export type SignedConta = { readonly account: string; readonly owner: Owner }

/** What the engine says of the profiles a Conta opens, as that Conta. */
export type ProfileDirectory = {
  open(
    account: string,
    input: Parameters<typeof openProfile>[0],
  ): Promise<Outcome<OpenedProfile>>
  inUse(account: string, opened: OpenedProfile): ReturnType<typeof inUseFrom>
}

const inUseFrom = (engine: Engine, account: string, opened: OpenedProfile) =>
  engine.run(profileInUse(opened), { account })

/** `engine` takes each call's `account` as it comes (`appSignedEngine`). */
export const profilesFromEngine = (engine: Engine): ProfileDirectory => ({
  open: (account, input) => engine.run(openProfile(input), { account }),
  inUse: (account, opened) => inUseFrom(engine, account, opened),
})

/** `profile` of a session whose profile closed: no Pessoa's slug. */
const CLOSED = ''

const textOrNull = (value: unknown) =>
  typeof value === 'string' ? value : null

/** The profile kept with the session, while `proof` opens it: `own` for none,
 * `closed` for one that was closed or lacks its proof. */
export function keptProfile(
  db: AuthDatabase,
  session: string,
  { proof, now }: { proof: string | undefined; now: number },
): OpenedProfile | 'own' | 'closed' {
  const row = db
    .prepare(
      `SELECT profile, profile_household, profile_membership, signed_membership,
        profile_pin_salt, profile_proof_hash, profile_until
       FROM web_sessions WHERE token_hash = ?`,
    )
    .get(session)
  const person = textOrNull(row?.profile)
  // A session that ended meanwhile is nobody's own.
  if (!row || person === CLOSED) return 'closed'
  if (person === null) return 'own'
  const pin = textOrNull(row.profile_pin_salt)
  const proven =
    pin === null ||
    (proof !== undefined &&
      row.profile_proof_hash === tokenHash(proof) &&
      Number(row.profile_until) > now)
  if (!proven) return 'closed'
  return {
    person,
    household: textOrNull(row.profile_household),
    membership: textOrNull(row.profile_membership) ?? '',
    signedMembership: textOrNull(row.signed_membership) ?? '',
    pin,
  }
}

/** When the proof of the PIN typed for the session's profile ends; null for a
 * profile opened without one. */
export function provenUntil(db: AuthDatabase, session: string) {
  const row = db
    .prepare('SELECT profile_until FROM web_sessions WHERE token_hash = ?')
    .get(session)
  return typeof row?.profile_until === 'number' ? row.profile_until : null
}

/** The profile a login has open, as what plays it elsewhere keeps it (#4029). */
export type HandedProfile = {
  /** On a browser that entered with the Casa's password (#4068), where nobody
   * signed in: `account` is then empty. */
  readonly casa?: true
  /** The hash of the login, or of that browser's cookie. */
  readonly session: string
  readonly account: string
  readonly opened: OpenedProfile
}

// The image before profiles reads only `expires_at`. A session with a profile,
// even a closed one, is over for it; one without is what it always was.
const HIDDEN = `login_expires_at = ${LOGIN_ENDS}, expires_at = 0`
const RESTORED = `expires_at = ${LOGIN_ENDS}, login_expires_at = NULL`

/** Keeps `opened` with the session, in place of what it had, and drops what
 * it asked and waits for Google: it was asked in another profile. The proof
 * for the browser, or null when the profile takes none. */
export function keepProfile(
  db: AuthDatabase,
  session: string,
  opened: OpenedProfile,
  { own, now }: { own: boolean; now: number },
): string | null {
  const proof =
    opened.pin === null ? null : randomBytes(32).toString('base64url')
  // Her own without a PIN is a session as any other.
  const profile = own && proof === null ? null : opened.person
  db.prepare('DELETE FROM asked_actions WHERE session_hash = ?').run(session)
  db.prepare(
    `UPDATE web_sessions SET profile = ?, profile_household = ?,
      profile_membership = ?, signed_membership = ?, profile_pin_salt = ?,
      profile_proof_hash = ?, profile_until = ?,
      confirmed_until = NULL, confirmation_scope = NULL,
      ${profile === null ? RESTORED : HIDDEN}
     WHERE token_hash = ?`,
  ).run(
    profile,
    opened.household,
    opened.membership,
    opened.signedMembership,
    opened.pin,
    proof && tokenHash(proof),
    proof && now + PIN_PROOF_MS,
    session,
  )
  return proof
}

/** Closes the profile `opened`, unless the session opened another meanwhile:
 * from here on the browser chooses, and is never back in the Conta's own by
 * itself. */
export function closeProfile(
  db: AuthDatabase,
  session: string,
  opened: OpenedProfile,
) {
  db.prepare(
    `UPDATE web_sessions SET profile = ?, profile_household = NULL,
      profile_membership = NULL, signed_membership = NULL,
      profile_pin_salt = NULL, profile_proof_hash = NULL, profile_until = NULL
     WHERE token_hash = ? AND profile = ? AND profile_household IS ?
      AND profile_membership = ? AND signed_membership = ? AND profile_pin_salt IS ?`,
  ).run(
    CLOSED,
    session,
    opened.person,
    opened.household,
    opened.membership,
    opened.signedMembership,
    opened.pin,
  )
}

/** The profile in use does not open this. The message says why
 * (`BORROWED_PROFILE`, `CHOOSE_PROFILE`, `OTHER_PROFILE`). */
export class ProfileRefused extends Error {
  constructor(reason: string) {
    super(reason)
    noteRefusal(reason)
  }
}

/** The profile in use, for a page of it; null with no login. Refused with none
 * open, and to a page drawn for another (#3677): what it asks or writes was
 * meant for whom it shows. A page that names nobody writes in no profile
 * someone else opened. */
export function openedFor(request: Request, session: ProfileSession) {
  if (session.state === 'none') return null
  if (session.state === 'choose') throw new ProfileRefused(CHOOSE_PROFILE)
  const { actor, borrowed } = session
  const drawnFor = request.headers.get(PAGE_PROFILE)
  const reads = request.method === 'GET' || request.method === 'HEAD'
  if (drawnFor === null ? borrowed && !reads : drawnFor !== actor.person)
    throw new ProfileRefused(OTHER_PROFILE)
  return session
}

/** As `openedFor`, for what takes her own sign-in: refused in a profile
 * someone else opened. */
export function ownOwner(request: Request, session: ProfileSession) {
  const opened = openedFor(request, session)
  if (opened?.borrowed) throw new ProfileRefused(BORROWED_PROFILE)
  return opened && opened.actor
}

/** What of an ordinary form takes her own sign-in: refused before it goes to
 * Google, which would confirm who opened the profile. */
export function ownSignInOf(owner: Owner) {
  if (owner.borrowed) throw new ProfileRefused(BORROWED_PROFILE)
}

/** The answer of a route that ended in `ProfileRefused`, or null for any
 * other error. */
export const profileRefusal = (error: unknown) =>
  error instanceof ProfileRefused
    ? Response.json(
        { error: error.message },
        {
          status: error.message === OTHER_PROFILE ? 409 : 403,
          headers: { 'cache-control': 'no-store' },
        },
      )
    : null
