import {
  cancelHouseholdLink,
  readHouseholdLink,
  readHouseholdPassword,
  shareHousehold,
  signInHouseholdLink,
  type Engine,
  type HouseholdAccess,
  type Outcome,
} from '@filmes/engine'
import { HOUSEHOLD_LINK_PATH } from '@filmes/finder/household-page'
import { renderSVG } from 'uqr'
import type {
  HouseholdInvite,
  HouseholdShareAction,
} from '#/content/household-share'
import { shortDate } from '#/ui/dates'
import { logEngineError } from './engine-log'
import { object } from './is-object'
import { attemptLimit } from './attempt-limit'
import type { Owner } from './owners'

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
      return { url, until: shortDate(expiresOn), qr: renderSVG(url) }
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
  if (attempts.waiting(client, Date.now())) return refused(429, 'busy')
  if (typeof token !== 'string' || token.length > 64) return invalid
  const read = await engine.run(readHouseholdLink(token))
  if (read.exitCode !== 0) return given(read)
  if (read.output === null) {
    attempts.wrong(client, Date.now())
    return missing
  }
  return action === 'aceitar'
    ? enter(engine, token)
    : answer(invite(read.output, owner, open))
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
