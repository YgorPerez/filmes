import {
  cancelHouseholdLink,
  readHouseholdLink,
  readHouseholdPassword,
  shareHousehold,
  signInHouseholdLink,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import { HOUSEHOLD_LINK_PATH } from '@filmes/finder/household-page'
import { renderSVG } from 'uqr'
import type { HouseholdShareAction } from '#/content/household-share'
import { shortDate } from '#/ui/dates'
import { invalid, missing, reply } from './app-reply'
import { appEngine, logEngineError } from './engine'
import { identity } from './form-post'
import { openHouseholdBrowser } from './households'
import { object } from './is-object'
import { attemptLimit, clientIpHash, type Owner } from './owners'

// Entrar na Casa (#3205, spec #3166, D31), `POST /api/casa/<action>`: the
// password and the Link da Casa for a Dono signed in to the site, and what
// opening the link does. The secrets go only in the body of a POST and of
// its answer, never in an address: the link carries its token after the `#`,
// which no browser sends. Server only.

const attempts = attemptLimit({ max: 10, windowMs: 60_000, waitMs: 60_000 })
const forbidden = () => reply({ error: 'forbidden' }, 403)

export async function serveHouseholdShare(
  request: Request,
  action: HouseholdShareAction,
) {
  const { owner, origin } = await identity(request)
  // A cookie of this site's own page: neither a device's token nor a phone's.
  if (
    !origin ||
    request.headers.get('origin') !== origin ||
    request.headers.has('authorization')
  )
    return forbidden()
  const body: unknown = await request.json().catch(() => null)
  if (!object(body)) return invalid()
  if (action === 'convite' || action === 'aceitar')
    return openLink(request, action, body.chave, { owner, origin })
  if (!owner) return forbidden()
  if (typeof body.casa !== 'string') return invalid()
  return forOwner(appEngine(), action, body.casa, owner, origin)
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
  if (outcome.exitCode === 0) return reply(shown(outcome.output))
  const { code } = outcome.output.error
  if (code === 'unknown_household') return missing()
  if (code === 'invalid_usage') return reply({ error: 'refused' }, 409)
  logEngineError(outcome)
  return reply({ error: 'unavailable' }, 503)
}

/** The Casa's name for who opened its link, then the way in: the browser
 * session the password gives. One signed in to a Conta keeps it. */
async function openLink(
  request: Request,
  action: 'convite' | 'aceitar',
  token: unknown,
  { owner, origin }: { owner: Owner | null; origin: string },
) {
  if (action === 'aceitar' && owner) return forbidden()
  const client = clientIpHash(request)
  if (attempts.waiting(client, Date.now())) return reply({ error: 'busy' }, 429)
  if (typeof token !== 'string' || token.length > 64) return invalid()
  const read = await appEngine().run(readHouseholdLink(token))
  if (read.exitCode !== 0) return given(read)
  if (read.output === null) {
    attempts.wrong(client, Date.now())
    return missing()
  }
  if (action === 'convite')
    return reply({ name: read.output.name, signedIn: owner !== null })
  const access = await appEngine().run(signInHouseholdLink(token))
  if (access.exitCode !== 0) return given(access)
  const entered = reply({})
  entered.headers.set(
    'set-cookie',
    openHouseholdBrowser(request, access.output, origin.startsWith('https:')),
  )
  return entered
}
