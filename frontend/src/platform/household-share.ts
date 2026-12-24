import {
  cancelHouseholdLink,
  readHouseholdLink,
  readHouseholdPassword,
  shareHousehold,
  signInHouseholdLink,
  pairSignedIn,
  type Engine,
  type HouseholdAccess,
  type Outcome,
} from '@filmes/engine'
import { HOUSEHOLD_LINK_PATH } from '@filmes/finder/household-page'
import { renderSVG } from 'uqr'
import { lastLinkDay } from '../../server/household-link'
import type {
  HouseholdInvite,
  HouseholdShareAction,
} from '#/content/household-share'
import { logEngineError } from './engine-log'
import { object } from './is-object'
import { attemptLimit, type AttemptLimit } from './attempt-limit'
import type { Owner, RequestLimit } from './owners'

// Entrar na Casa (#3205, spec #3166, D31), `POST /api/casa/<action>`: the
// password and the Link da Casa for a Dono signed in to the site, and what
// opening the link does. The secrets go only in the body of a POST and of
// its answer, never in an address: the link carries its token after the `#`,
// which no browser sends. `serveHouseholdLogin` calls it, once the request
// proved to come from this site's own page. Server only.

const attempts = attemptLimit({ max: 10, windowMs: 60_000, waitMs: 60_000 })

interface Asked {
  readonly engine: Engine
  readonly action: HouseholdShareAction
  readonly body: unknown
  readonly owner: Owner | null
  readonly origin: string
  /** The hash of who asks, for the limit of attempts. */
  readonly client: string
  /** The Casa this browser is already in. */
  readonly open: string | undefined
}

interface Answer {
  readonly status: number
  readonly body: unknown
  /** The Casa this browser now enters. */
  readonly access?: HouseholdAccess
}

const answer = (body: unknown, status = 200): Answer => ({ status, body })
const refused = (status: number, error: string) => answer({ error }, status)
const forbidden = refused(403, 'forbidden')
const invalid = refused(400, 'invalid_request')
const missing = refused(404, 'not_found')
const busy = refused(429, 'busy')

export async function answerHouseholdShare(asked: Asked): Promise<Answer> {
  const { engine, action, body, owner, origin } = asked
  if (!object(body)) return invalid
  if (action === 'convite' || action === 'aceitar')
    return openLink(asked, action, body.chave)
  if (!owner) return forbidden
  if (typeof body.casa !== 'string') return invalid
  return forOwner(engine, action, body.casa, owner, origin)
}

/** What a Dono member asks of her Casa. */
async function forOwner(
  engine: Engine,
  action: Exclude<HouseholdShareAction, 'convite' | 'aceitar'>,
  household: string,
  { person }: Owner,
  origin: string,
) {
  const as = { owner: person }
  if (action === 'senha')
    return given(await engine.run(readHouseholdPassword({ household }), as))
  if (action === 'cancelar')
    return given(
      await engine.run(cancelHouseholdLink({ household }), as),
      () => ({}),
    )
  return given(
    await engine.run(shareHousehold({ household }), as),
    ({ token, expiresOn }) => {
      const url = `${origin}${HOUSEHOLD_LINK_PATH}#${token}`
      return { url, until: lastLinkDay(expiresOn), qr: renderSVG(url) }
    },
  )
}

/** The answer, or a refusal that says nothing of the Casa. */
function given<A>(
  outcome: Outcome<A>,
  shown: (output: A) => unknown = (a) => a,
) {
  if (outcome.exitCode === 0) return answer(shown(outcome.output))
  const { code } = outcome.output.error
  if (code === 'unknown_household') return missing
  if (code === 'invalid_usage') return refused(409, 'refused')
  logEngineError(outcome)
  return refused(503, 'unavailable')
}

/** The Casa's name for who opened its link, then the way in. A browser
 * signed in to a Conta keeps it. */
async function openLink(
  { engine, owner, client, open }: Asked,
  action: 'convite' | 'aceitar',
  token: unknown,
) {
  if (action === 'aceitar' && owner) return forbidden
  const casa = await linkOf(engine, client, token)
  if ('status' in casa) return casa
  return action === 'aceitar'
    ? enter(engine, casa.token)
    : answer(invite(casa, owner, open))
}

/** The Casa of a link, or why it does not open. */
async function linkOf(
  engine: Engine,
  client: string,
  token: unknown,
): Promise<Answer | { token: string; household: string; name: string }> {
  if (attempts.waiting(client, Date.now())) return busy
  if (typeof token !== 'string' || token.length > 64) return invalid
  const read = await engine.run(readHouseholdLink(token))
  // Others of hers were answered while this one was read.
  if (attempts.waiting(client, Date.now())) return busy
  if (read.exitCode !== 0) return given(read)
  if (read.output === null) {
    attempts.wrong(client, Date.now())
    return missing
  }
  return { ...read.output, token }
}

/** Why the link of `body` no longer enters; null while it does. */
export async function linkEnded(engine: Engine, body: unknown) {
  if (!object(body) || typeof body.chave !== 'string') return invalid
  const read = await engine.run(readHouseholdLink(body.chave))
  if (read.exitCode !== 0) return given(read)
  return read.output === null ? missing : null
}

const invite = (
  casa: { household: string; name: string },
  owner: Owner | null,
  open: string | undefined,
): HouseholdInvite => ({
  name: casa.name,
  signedIn: owner !== null,
  leaves: !owner && open !== undefined && open !== casa.household,
})

/** The access the password gives, for the session of this browser. */
async function enter(engine: Engine, token: string): Promise<Answer> {
  const access = await engine.run(signInHouseholdLink(token))
  return access.exitCode === 0
    ? { ...answer({}), access: access.output }
    : given(access)
}

const HOUSEHOLD_LINK_ACTIONS = ['casa-convite', 'casa-entrar'] as const
type LinkAction = (typeof HOUSEHOLD_LINK_ACTIONS)[number]
export const isHouseholdLinkAction = (action: string): action is LinkAction =>
  HOUSEHOLD_LINK_ACTIONS.some((known) => known === action)

/** The Link da Casa in the app (#3206), `POST /api/tv/<action>` with
 * `{ chave }`: the Casa it is of, then this device in it, as with the
 * identifier and the password. It waits by the site's limits of the link and
 * by those of the password. */
export async function answerDeviceLink({
  engine,
  action,
  body,
  client,
  device,
  passwords,
  entries,
}: {
  readonly engine: Engine
  readonly action: LinkAction
  readonly body: unknown
  readonly client: string
  readonly device: { readonly target: boolean; readonly installation?: string }
  /** The wrong passwords of the Casa's sign-in. */
  readonly passwords: AttemptLimit
  /** The entries that worked, by the password or the link. */
  readonly entries: RequestLimit
}): Promise<Answer> {
  const enters = action === 'casa-entrar'
  const waits = () => {
    const now = Date.now()
    return (
      attempts.waiting(client, now) ||
      passwords.waiting(client, now) ||
      (enters && entries.waiting(client, now))
    )
  }
  if (waits()) return busy
  if (!object(body)) return invalid
  const { chave } = body
  if (typeof chave !== 'string' || chave.length > 64) return invalid
  const read = await (enters
    ? engine.run(signInHouseholdLink(chave))
    : engine.run(readHouseholdLink(chave)))
  // As in `signInBrowser`: checked again, and no await until it is counted.
  if (waits()) return busy
  const failed = read.exitCode !== 0 && read.output.error.code
  if (failed && failed !== 'invalid_usage') return given(read)
  if (read.exitCode !== 0 || read.output === null) {
    attempts.wrong(client, Date.now())
    return missing
  }
  if (!('revision' in read.output)) return answer(read.output)
  entries.count(client, Date.now())
  // The link is read once more as it pairs: cancelled by then, it is over.
  const { target, installation } = device
  const paired = await engine.run(
    pairSignedIn(read.output, target, installation, chave),
  )
  return paired.exitCode !== 0 && paired.output.error.code === 'invalid_usage'
    ? missing
    : given(paired)
}
