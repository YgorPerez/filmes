import {
  forgetService,
  serviceSummary,
  syncServices,
  type ServiceSummary,
} from '@filmes/engine'
import {
  SIMKL_CALLBACK,
  SIMKL_CONNECT,
  SIMKL_DISCONNECT,
  SIMKL_PATH as PAGE,
  SIMKL_READ,
} from '#/content/connected-services'
import { appEngine, logEngineError, syncServicesSoon } from './engine'
import type { ServiceVisitor } from './connected-service'
import { authFromEnvironment, type Owner } from './owners'
import { peopleDirectory } from './people-directory'
import { serverEnv } from './server-env'
import { Simkl, simklOptions } from './simkl'
import { traktOptions } from './trakt'

// The browser's side of a connected service that is read (#4197): the `/simkl` page, its connect, "Ler agora" and disconnect,
// and the reading that starts as she opens the Finder. Trakt's is in `imports.ts`. The engine does the reading
// (`packages/engine/src/imports/service-sync.ts`) and says who may not connect: a child.

const SERVICE = 'simkl'

const NOBODY: ServiceSummary = {
  child: false,
  titles: 0,
  own: 0,
  waiting: [],
  stopped: null,
  undo: null,
}

const summaryOf = async (person: string) => {
  const outcome = await appEngine().run(
    serviceSummary({ person, service: SERVICE }),
  )
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

async function browserSimkl(request: Request): Promise<{
  simkl: Simkl
  origin: string
  identity: (Owner & ServiceVisitor) | null
} | null> {
  const options = simklOptions(serverEnv())
  if (!options) return null
  const auth = authFromEnvironment()
  if (!auth.google) return null
  const session = auth.verifiedSession(request)
  const person = session && (await auth.current(request))
  return {
    simkl: new Simkl(options),
    origin: options.origin,
    identity:
      person && session ? { ...person, sessionHash: session.hash } : null,
  }
}

/** What `/simkl` shows, and the one place a screen of all of them asks
 * (#4196). */
export async function simklPage(request: Request) {
  const browser = await browserSimkl(request)
  // Off, or without its keys, there is no such page.
  if (!browser) return { status: 'off' } as const
  const { identity } = browser
  const simkl: Simkl = browser.simkl
  if (!identity) return { status: 'login' } as const
  const summary = await summaryOf(identity.person)
  if (summary?.child) return { status: 'child' } as const
  const { titles, own, waiting, stopped } = summary ?? NOBODY
  const brought = { name: identity.name, titles, own, waiting }
  if (!simkl.connected(identity))
    return { status: 'disconnected', ...brought } as const
  const last = simkl.lastSync(identity)
  return {
    status: 'connected',
    ...brought,
    reading: simkl.syncing(identity),
    /** In milliseconds; null before the first one ends. */
    readAt: last?.syncedAt ?? null,
    failed: last?.failure != null,
    /** Simkl takes no more of her requests until then. */
    waitUntil:
      (last?.waitUntil ?? 0) > Date.now() ? (last?.waitUntil ?? null) : null,
    /** Too much of her list there is gone at once, and it waits for her. */
    stopped: stopped && { titles: stopped.titles, of: stopped.of },
  } as const
}
export type SimklPageView = Exclude<
  Awaited<ReturnType<typeof simklPage>>,
  { status: 'off' }
>

/** What her own page of Importar needs of it: whether she connected hers,
 * or nothing when it is not for her. */
export async function simklLink(
  person: string,
): Promise<{ connected: boolean } | undefined> {
  const options = simklOptions(serverEnv())
  const found = options && (await peopleDirectory(appEngine()).bySlug(person))
  if (!found || (await summaryOf(person))?.child !== false) return undefined
  return { connected: new Simkl(options).connected(found) }
}

/** Syncs her services, never rejecting: what fails stays in the sync record
 * of each and in the log. */
async function sync(person: string, asked: boolean) {
  const outcome = await appEngine().run(syncServices({ person, asked }))
  if (outcome.exitCode !== 0) logEngineError(outcome)
  // Another one had started before what she asks for now.
  else if (asked && outcome.output.busy) syncServicesSoon([person], 'session')
}

/** A short list is there when the page comes back; a long one says it is
 * being read. */
const PATIENCE_MS = 1500
const readForPage = (person: string) =>
  Promise.race([
    sync(person, true),
    new Promise<void>((resolve) => {
      setTimeout(resolve, PATIENCE_MS).unref()
    }),
  ])

const seeOther = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })

export async function handleSimklRequest(request: Request) {
  const { pathname } = new URL(request.url)
  if (
    pathname !== SIMKL_CONNECT &&
    pathname !== SIMKL_CALLBACK &&
    pathname !== SIMKL_DISCONNECT &&
    pathname !== SIMKL_READ
  )
    return null
  const browser = await browserSimkl(request)
  // Off, these are no addresses of the site.
  if (!browser) return null
  const { simkl, origin, identity } = browser
  if (!identity) return simkl.handle(request, null)
  const { person } = identity
  // A child's profile connects nothing, whatever the page showed. What she had
  // from before, she may still take out.
  const leaving = pathname === SIMKL_DISCONNECT
  if (!leaving && (await summaryOf(person))?.child !== false)
    return simkl.handle(request, null)
  if (pathname === SIMKL_READ) {
    if (request.method !== 'POST') return new Response(null, { status: 405 })
    if (request.headers.get('origin') !== origin)
      return new Response('Origem recusada', { status: 403 })
    await readForPage(person)
    return seeOther(PAGE)
  }
  const answer = await simkl.handle(request, identity, async () => {
    const outcome = await appEngine().run(
      forgetService({ person, service: SERVICE }),
    )
    if (outcome.exitCode !== 0) logEngineError(outcome)
    return outcome.exitCode === 0
  })
  if (pathname === SIMKL_CALLBACK && answer.headers.get('Location') === PAGE)
    await readForPage(person)
  return answer
}

/** When each Pessoa may be read again as she opens the Finder: the engine
 * keeps the real time, this only spares it the question. */
const nextRead = new Map<string, number>()
const EVERY_MS = 15 * 60_000

/** She opened the Finder: reads what changed there since, and sends what
 * could not go before, at most once in 15
 * minutes, and nobody waits for it. */
export function readServicesSoon(person: string, now = Date.now()) {
  if (now < (nextRead.get(person) ?? 0)) return
  const env = serverEnv()
  if (!simklOptions(env) && !traktOptions(env)) return
  nextRead.set(person, now + EVERY_MS)
  void sync(person, false)
}
