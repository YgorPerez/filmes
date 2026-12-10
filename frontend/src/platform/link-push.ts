// The push opt-in of the Session link (#583, map #457): the Presente the
// link chose subscribes this browser for herself, or asks whether it
// already is hers, by `fetch` to `/participar/avisos` (JSON, this site
// only). The Session and the Presente come from the link, revalidated like
// every link write; the write is signed as the Session's Dono (ADR 0005).
// Server only.

import {
  deviceLabel,
  pushSubscriptions,
  readSession,
  subscribePush,
  yamlToJson,
  type Engine,
} from '@filmes/engine'
import { sessionLinkSearch } from '#/content/session-link-address'
import { appEngine, logEngineError } from './engine'
import { answer, isText, record, subscriptionOf } from './push'
import { serverEnv } from './server-env'
import { resolveSessionLink } from './session-link'

type LinkPushRequest =
  | {
      action: 'subscribe'
      subscription: { endpoint: string; keys: { p256dh: string; auth: string } }
    }
  | { action: 'status'; endpoint: string }

function parse(body: Record<string, unknown>): LinkPushRequest | null {
  if (body.action === 'subscribe') {
    const subscription = subscriptionOf(body.subscription)
    return subscription && { action: 'subscribe', subscription }
  }
  return body.action === 'status' && isText(body.endpoint)
    ? { action: 'status', endpoint: body.endpoint }
    : null
}

/** Who opened the Session, who signs the link's writes. */
export async function sessionOwner(
  engine: Engine,
  session: string,
): Promise<string | undefined> {
  const read = await engine.run(readSession(session))
  if (read.exitCode !== 0) return undefined
  const owner = yamlToJson(read.output.frontmatter.get('owner') ?? null)
  return typeof owner === 'string' ? owner : undefined
}

/** Whether `endpoint` is one of her browsers; null when it cannot be read. */
async function subscribed(
  engine: Engine,
  person: string,
  endpoint: string,
): Promise<boolean | null> {
  const list = await engine.run(pushSubscriptions(person))
  if (list.exitCode === 0)
    return list.output.some((s) => s.endpoint === endpoint)
  logEngineError(list)
  return null
}

/** `POST /participar/avisos`: `subscribe` stores this browser for the
 * chosen Presente, `status` says whether it already is hers; both answer
 * `{ subscribed }`. 403 from another site, 400 for a body it cannot read,
 * 404 for a link that does not open or a Presente it did not choose. */
export async function linkPushAction(
  request: Request,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Response> {
  if (request.headers.get('origin') !== origin)
    return answer(403, { error: 'Origem recusada' })
  const body = record(await request.json().catch(() => null))
  const asked = parse(body)
  if (asked === null) return answer(400, { error: 'Pedido inválido' })
  const link = await resolveSessionLink(
    sessionLinkSearch(body),
    engine,
    database,
    null,
  )
  if (!link?.selected) return answer(404, { error: 'Link inválido' })
  const person = link.selected.person
  if (asked.action === 'status') {
    const found = await subscribed(engine, person, asked.endpoint)
    return found === null
      ? answer(503, { error: 'indisponível' })
      : answer(200, { subscribed: found })
  }
  const author = await sessionOwner(engine, link.session)
  const agent = request.headers.get('user-agent') ?? ''
  const done = await engine.run(
    subscribePush(
      person,
      { ...asked.subscription, device: deviceLabel(agent) },
      author === undefined ? {} : { author },
    ),
  )
  if (done.exitCode === 0) return answer(200, { subscribed: true })
  logEngineError(done)
  return answer(503, { error: 'indisponível' })
}

/** `/participar/avisos`, for the app. */
export const serveLinkPush = (request: Request) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return linkPushAction(request, appEngine(), AUTH_DATABASE_PATH, APP_ORIGIN)
}
