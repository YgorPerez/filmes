import {
  acceptFriendInvite,
  cancelFriendInvite,
  createFriendInvite,
  friendInvite,
  inviterAccount,
  readFriendInvite,
  setProfilePublic,
  type Engine,
  type FriendInvite,
  type OpenedFriendInvite,
  type PersonLogin as Owner,
} from '@filmes/engine'
import {
  friendInvitePath,
  isInviteKey,
  type FriendInviteView,
} from '@filmes/finder/friend-invite'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { logEngineError } from './engine-log'
import { serverEnv } from './server-env'
import { signingKey } from './signing-key'

// The Convite de amizade on the app (#3201, spec #3166, D27), for the site, the phone and the TV: her link is her
// Perfil with the code after the `#`, which no browser sends (`packages/finder/friend-invite.ts`). The code is the
// engine's token and, on top, an HMAC over it, her slug and the id of her Conta with the Session link's key: it works
// only while the slug is hers, one the app never issued is refused before the engine reads any invite, and what
// users.sqlite, its backups or "Baixar meus dados" hold is not a link. Nothing here writes the code to a log. Server
// only.

/** What the link needs of the server. */
export type InviteSite = {
  database: string
  origin: string | undefined
}

export const inviteSite = (): InviteSite => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return { database: AUTH_DATABASE_PATH, origin: APP_ORIGIN }
}

/** Whose link it is: her slug and the Conta that has it. */
type Holder = { handle: string; account: string }

const sign = ({ handle, account }: Holder, token: string, key: Uint8Array) =>
  createHmac('sha256', key)
    .update('friend-invite:v1\0')
    .update(`${handle}\0${account}\0${token}`)
    .digest('base64url')

/** The Conta that is the Pessoa `handle` now; null for none. */
async function holderOf(engine: Engine, handle: string) {
  const read = await engine.run(inviterAccount(handle))
  if (read.exitCode === 0)
    return read.output === null ? null : { handle, account: read.output }
  logEngineError(read)
  return null
}

/** An invite someone opened. */
export type InviteLink = { handle: string; key: string }

/** The engine's token inside a code the app issued to who has `handle` now,
 * or null. */
async function verifiedToken(
  engine: Engine,
  { handle, key: code }: InviteLink,
  database: string,
) {
  const key = signingKey(database, false)
  if (key === null || !isInviteKey(code)) return null
  const holder = await holderOf(engine, handle)
  if (holder === null) return null
  const [token = '', signature = ''] = code.split('.')
  return timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(sign(holder, token, key)),
  )
    ? token
    : null
}

const dayBefore = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10)

/** Her invite with its address; null when the server cannot give one. */
async function liveOf(
  engine: Engine,
  { person }: Owner,
  { token, expiresOn }: FriendInvite,
  { database, origin }: InviteSite,
): Promise<FriendInviteView['live']> {
  const key = signingKey(database, true)
  const holder = await holderOf(engine, person)
  if (key === null || !origin || holder === null) return null
  const code = `${token}.${sign(holder, token, key)}`
  return {
    url: new URL(friendInvitePath(person, code), origin).href,
    lastDay: dayBefore(expiresOn),
  }
}

/** Her invite as Adicionar shows it; null when the engine cannot run. */
export async function inviteView(
  engine: Engine,
  owner: Owner,
  site: InviteSite,
): Promise<FriendInviteView | null> {
  const read = await engine.run(friendInvite, { owner: owner.person })
  if (read.exitCode !== 0) {
    logEngineError(read)
    return null
  }
  const { profile, live } = read.output
  return { profile, live: live && (await liveOf(engine, owner, live, site)) }
}

const author = ({ name, email }: Owner) => ({ author: { name, email } })

const isClosed = ({ reason }: { reason?: string | null }) =>
  reason === 'profile_closed'

/** Opens her Perfil, which only she asks for; false when it could not. */
async function openProfile(engine: Engine, owner: Owner) {
  const opened = await engine.run(
    setProfilePublic({ person: owner.person, public: true, ...author(owner) }),
    { owner: owner.person },
  )
  if (opened.exitCode !== 0) logEngineError(opened)
  return opened.exitCode === 0
}

/** Her invite, made when she has none. `open` opens a closed Perfil first,
 * which only she asks for; without it, the answer says it is closed. */
export async function makeInvite(
  engine: Engine,
  owner: Owner,
  site: InviteSite,
  open: boolean,
): Promise<FriendInviteView | null> {
  const as = { owner: owner.person }
  const make = () => engine.run(createFriendInvite(author(owner)), as)
  let made = await make()
  // Only after the engine said that nothing else is in the way.
  if (open && made.exitCode !== 0 && isClosed(made.output.error)) {
    if (!(await openProfile(engine, owner))) return null
    made = await make()
  }
  if (made.exitCode === 0) {
    const live = await liveOf(engine, owner, made.output, site)
    return live && { profile: 'open', live }
  }
  const { reason } = made.output.error
  if (isClosed(made.output.error)) return { profile: 'closed', live: null }
  if (reason === 'profile_hidden') return { profile: 'hidden', live: null }
  logEngineError(made)
  return null
}

/** Ends her invite; false when it could not. */
export async function cancelInvite(engine: Engine, owner: Owner) {
  const done = await engine.run(cancelFriendInvite(author(owner)), {
    owner: owner.person,
  })
  if (done.exitCode !== 0) logEngineError(done)
  return done.exitCode === 0
}

/** Who invites, for `viewer`; null when the link only opens her Perfil,
 * which never says why. */
export async function inviterOf(
  engine: Engine,
  link: InviteLink,
  viewer: string | null,
  database: string,
): Promise<OpenedFriendInvite | null> {
  const token = await verifiedToken(engine, link, database)
  if (token === null) return null
  const read = await engine.run(
    readFriendInvite({ handle: link.handle, token, viewer }),
  )
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

export type InviteAnswer =
  /** `mutual`: who invites follows her too. */
  { accepted: string; mutual: boolean } | { refused: 'ended' | 'failed' }

/** `owner` accepts it: she and who invites follow each other or, with her
 * Perfil closed, she follows alone. `open` opens it first, once the invite is
 * known to work for her. */
export async function acceptInvite(
  engine: Engine,
  owner: Owner,
  link: InviteLink & { open: boolean },
  database: string,
): Promise<InviteAnswer> {
  const token = await verifiedToken(engine, link, database)
  if (token === null) return { refused: 'ended' }
  if (link.open) {
    const read = await inviterOf(engine, link, owner.person, database)
    if (read === null) return { refused: 'ended' }
    if (read.closed && !(await openProfile(engine, owner)))
      return { refused: 'failed' }
  }
  const done = await engine.run(
    acceptFriendInvite({ handle: link.handle, token, ...author(owner) }),
    { owner: owner.person },
  )
  if (done.exitCode === 0)
    return { accepted: done.output.name, mutual: done.output.mutual }
  if (done.output.error.code === 'invalid_usage') return { refused: 'ended' }
  logEngineError(done)
  return { refused: 'failed' }
}
