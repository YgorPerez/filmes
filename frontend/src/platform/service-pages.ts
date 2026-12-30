import {
  answerSends,
  answerServiceStop,
  dismissWaiting,
  forgetService,
  serviceSummary,
  undoServiceSends,
  type ServiceSummary,
} from '@filmes/engine'
import {
  isServiceId,
  SERVICE_IDS,
  type ServiceId,
} from '@filmes/engine/service-ids'
import {
  isConnectable,
  type ConnectableService,
  type ServiceError,
  type ServiceNotice,
  type ServiceView,
} from '@filmes/finder/service-connections'
import {
  callbackPath,
  connectPath,
  disconnectPath,
  servicePath,
  SERVICES_ANSWER,
  SERVICES_CREATE,
  SERVICES_DISMISS,
  SERVICES_PATH,
  SERVICES_SYNC,
  SERVICES_UNDO,
} from '#/content/connected-services'
import { AniListLogin, aniListOptions } from './anilist'
import type {
  ConnectedService,
  ServiceIdentity,
  ServiceVisitor,
} from './connected-service'
import {
  appEngine,
  logEngineError,
  syncServicesOf,
  syncServicesSoon,
} from './engine'
import { authFromEnvironment, type Owner } from './owners'
import { Kitsu, kitsuOptions } from './kitsu'
import { MyAnimeListLogin, malOptions } from './mal'
import { peopleDirectory } from './people-directory'
import { serverEnv } from './server-env'
import { Simkl, simklOptions } from './simkl'
import { Trakt, traktOptions } from './trakt'

// The browser's side of the connected services (#4196): the one screen of all of them, `/servicos`, each one's login and
// disconnect, the sync she asks for, her answer to a stopped deletion and the undo of what the Finder sent. The engine does the
// work (`packages/engine/src/imports/service-sync.ts`) and says who may not connect: a child. A new service is a line here,
// besides its provider and its words (`@filmes/finder/service-connections`). The app does the same through these same steps
// (`finder-services.ts`).

type Env = ReturnType<typeof serverEnv>
type Visitor = Owner & ServiceVisitor

/** Each service she can connect; null while it is off or has no keys here. */
const CONNECTIONS: Readonly<
  Record<ConnectableService, (env: Env) => ConnectedService | null>
> = {
  trakt: (env) => {
    const options = traktOptions(env)
    return options && new Trakt(options)
  },
  simkl: (env) => {
    const options = simklOptions(env)
    return options && new Simkl(options)
  },
  anilist: (env) => {
    const options = aniListOptions(env)
    return options && new AniListLogin(options)
  },
  kitsu: (env) => {
    const options = kitsuOptions(env)
    return options && new Kitsu(options)
  },
  myanimelist: (env) => {
    const options = malOptions(env)
    return options && new MyAnimeListLogin(options)
  },
}

export const connectionOf = (service: ServiceId, env: Env) =>
  isConnectable(service) ? CONNECTIONS[service](env) : null

export const summaryOf = async (
  person: string,
  service: ServiceId,
): Promise<ServiceSummary | null> => {
  const outcome = await appEngine().run(serviceSummary({ person, service }))
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** Who asks: null when she is not signed in, and undefined on a site with no
 * login at all. */
async function visitorOf(
  request: Request,
): Promise<Visitor | null | undefined> {
  const auth = authFromEnvironment()
  if (!auth.google) return undefined
  const session = auth.verifiedSession(request)
  const person = session && (await auth.current(request))
  return person && session ? { ...person, sessionHash: session.hash } : null
}

/** An access that is not renewed ends within this: she is asked to connect
 * again while the sync still goes on. */
const ENDS_SOON_MS = 30 * 86_400_000

/** When her access ends, and whether that is soon. */
const endOf = (connection: ConnectedService, identity: ServiceIdentity) => {
  const endsAt = connection.endsAt(identity)
  return {
    endsAt,
    endsSoon: endsAt !== null && endsAt - Date.now() <= ENDS_SOON_MS,
  }
}

/** What the sync record says of a reading that did not end in time. */
const SLOW_READ = 'timed out'

function viewOf(
  service: ServiceId,
  connection: ConnectedService | null,
  identity: ServiceIdentity,
  summary: ServiceSummary | null,
): ServiceView {
  const connected = connection?.connected(identity) ?? false
  const last = connected ? connection?.lastSync(identity) : null
  const waiting = summary?.waiting ?? []
  const titles = summary?.titles ?? 0
  const waitUntil = last?.waitUntil ?? 0
  // With no answer of the engine, as most are.
  const reads = summary?.reads ?? true
  const sends = summary?.sends
  return {
    service,
    way: connection === null ? 'file' : reads ? 'both' : 'write',
    connected,
    // What came from Trakt stays by itself, as a file's does.
    remains:
      connection !== null &&
      !connected &&
      service !== 'trakt' &&
      (sends
        ? sends.last !== null
        : titles + waiting.filter(({ via }) => via === 'account').length > 0),
    titles,
    own: summary?.own ?? 0,
    counted: summary?.counted ?? 0,
    waiting: waiting.filter(({ dismissed }) => !dismissed),
    syncing: connected && connection!.syncing(identity),
    // Where it only sends, a sync with nothing to send is no news.
    syncedAt: sends ? sends.last : (last?.syncedAt ?? null),
    failed: last?.failure != null,
    waitUntil: waitUntil > Date.now() ? waitUntil : null,
    slow: last?.failure === SLOW_READ,
    ...(connected
      ? endOf(connection!, identity)
      : { endsAt: null, endsSoon: false }),
    stopped: connected ? (summary?.stopped ?? null) : null,
    undo: connected ? (summary?.undo ?? null) : null,
    sends: connected ? (sends ?? null) : null,
  }
}

/** What `/servicos` shows: every service that is on, and MyAnimeList's file
 * even while it is not. */
export async function servicesPage(request: Request) {
  const identity = await visitorOf(request)
  // With no login there is nobody to connect, and no such page.
  if (identity === undefined) return { status: 'off' } as const
  if (identity === null) return { status: 'login' } as const
  return {
    status: 'open',
    name: identity.name,
    ...(await identityServices(identity)),
  } as const
}
export type ServicesPageView = Exclude<
  Awaited<ReturnType<typeof servicesPage>>,
  { status: 'off' }
>

/** Every service that is on, as it is for her, and whether she is a child. */
export async function identityServices(identity: ServiceIdentity) {
  const env = serverEnv()
  const found = await Promise.all(
    SERVICE_IDS.map(async (service) => {
      const connection = connectionOf(service, env)
      if (connection === null && service !== 'myanimelist') return []
      const summary = await summaryOf(identity.person, service)
      return [
        {
          child: summary?.child ?? false,
          view: viewOf(service, connection, identity, summary),
        },
      ]
    }),
  )
  const all = found.flat()
  const child = all.some((one) => one.child)
  return {
    child,
    // What she had connected before, she may still take out.
    services: all.flatMap(({ view }) =>
      child && !view.connected && !view.remains ? [] : [view],
    ),
  }
}

/** What her own page of Importar needs of the services besides Trakt, which
 * has its own row there: the ones that are on, whether she connected each, and
 * when the access ends, if that is soon.
 * None for a child. */
export async function serviceLinks(
  person: string,
): Promise<
  { service: ServiceId; connected: boolean; endsAt: number | null }[]
> {
  const env = serverEnv()
  const on = SERVICE_IDS.flatMap((service) => {
    const connection = service === 'trakt' ? null : connectionOf(service, env)
    return connection ? [{ service, connection }] : []
  })
  if (on.length === 0) return []
  const found = await peopleDirectory(appEngine()).bySlug(person)
  if (!found || (await summaryOf(person, on[0]!.service))?.child !== false)
    return []
  return on.map(({ service, connection }) => {
    const { endsAt, endsSoon } = endOf(connection, found)
    return {
      service,
      connected: connection.connected(found),
      endsAt: endsSoon ? endsAt : null,
    }
  })
}

/** Syncs her services because she asked. */
export async function syncAsked(person: string) {
  const { busy } = await syncServicesOf({ person, asked: true })
  // Another one had started before what she asks for now.
  if (busy) syncServicesSoon([person], 'session')
}

/** What is short is there when the page comes back; what is long goes on, and
 * the page says so. Null when it was the long one. */
const PATIENCE_MS = 1500
export const withPatience = <A>(run: Promise<A>) =>
  Promise.race([
    run,
    new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), PATIENCE_MS).unref()
    }),
  ])

const seeOther = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })

/** A field of a form; null when it is not text. */
const textOf = (form: FormData, field: string) => {
  const value = form.get(field)
  return typeof value === 'string' ? value : null
}

const ANSWERS: Readonly<Record<string, 'confirm' | 'keep'>> = {
  tirar: 'confirm',
  devolver: 'keep',
}

/** What a step did, as the screen says it; neither when the screen shows it by
 * itself. */
export type StepDone = { feito?: ServiceNotice; erro?: ServiceError }

/** Her answer to the deletion that stopped the sync. */
export async function answerStop(
  person: string,
  service: ServiceId,
  stop: string | null,
  said: string | null,
): Promise<StepDone> {
  const answer = ANSWERS[said ?? '']
  if (stop === null || !answer) return { erro: 'falha' }
  const outcome = await appEngine().run(
    answerServiceStop({ person, service, stop, answer }),
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return {
      erro: outcome.output.error.code === 'invalid_usage' ? 'mudou' : 'falha',
    }
  }
  await withPatience(syncAsked(person))
  return { feito: answer === 'confirm' ? 'confirmada' : 'mantida' }
}

export async function undoSends(
  person: string,
  service: ServiceId,
): Promise<StepDone> {
  const outcome = await withPatience(
    appEngine()
      .run(undoServiceSends({ person, service }))
      .then((done) => {
        if (done.exitCode !== 0) logEngineError(done)
        return done
      }),
  )
  if (outcome === null) return {}
  if (outcome.exitCode !== 0) return { erro: 'falha' }
  return outcome.output.status === 'undone' ? { feito: 'desfeito' } : {}
}

/** She took a title with no place off the list. */
export async function dismiss(
  person: string,
  service: ServiceId,
  key: string | null,
): Promise<StepDone> {
  if (key === null) return { erro: 'falha' }
  const outcome = await appEngine().run(
    dismissWaiting({ person, service, key }),
  )
  if (outcome.exitCode === 0) return { feito: 'dispensado' }
  logEngineError(outcome)
  return { erro: 'falha' }
}

/** Takes out what came from the service, as she disconnects. */
export async function forgetIts(person: string, service: ServiceId) {
  const outcome = await appEngine().run(forgetService({ person, service }))
  if (outcome.exitCode !== 0) logEngineError(outcome)
  // What came from Trakt stays: this only ends what the sync keeps of the
  // account, and there is nothing left to take out.
  return service === 'trakt' || outcome.exitCode === 0
}

/** An entry of a list there. */
const isEntry = (id: unknown): id is number =>
  Number.isSafeInteger(id) && Number(id) > 0

/** Her word on the titles that may already be on her list there: `ids` are the
 * ones she saw. */
export async function answerCreate(
  person: string,
  service: ServiceId,
  answer: string | null,
  ids: unknown,
): Promise<StepDone> {
  if (
    service !== 'myanimelist' ||
    (answer !== 'criar' && answer !== 'deixar') ||
    !Array.isArray(ids) ||
    ids.length === 0 ||
    !ids.every(isEntry)
  )
    return { erro: 'falha' }
  const asked = [...new Set(ids)]
  const outcome = await appEngine().run(
    answerSends({ person, create: answer === 'criar', ids: asked }),
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return { erro: 'falha' }
  }
  // The page of a child's profile says why nothing goes.
  if (outcome.output.status === 'child') return {}
  if (answer === 'criar') await withPatience(syncAsked(person))
  // Another tab, or a new file, settled some of them first.
  return outcome.output.answered < asked.length
    ? { erro: 'mudou' }
    : { feito: 'respondido' }
}

const FORMS = [
  SERVICES_SYNC,
  SERVICES_ANSWER,
  SERVICES_UNDO,
  SERVICES_DISMISS,
  SERVICES_CREATE,
] as const

/** A form of the screen, about the service it names. */
async function handleForm(
  request: Request,
  pathname: (typeof FORMS)[number],
  env: Env,
) {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  if (request.headers.get('origin') !== env.APP_ORIGIN)
    return new Response('Origem recusada', { status: 403 })
  const form = await request.formData()
  const service = textOf(form, 'servico')
  const identity = await visitorOf(request)
  if (!identity || service === null || !isServiceId(service))
    return seeOther(SERVICES_PATH)
  const { person } = identity
  // It may have come by a file, with nothing connected.
  if (pathname === SERVICES_DISMISS)
    return seeOther(
      servicePath(
        service,
        await dismiss(person, service, textOf(form, 'titulo')),
      ),
    )
  if (
    !connectionOf(service, env)?.connected(identity) ||
    (await summaryOf(person, service))?.child !== false
  )
    return seeOther(SERVICES_PATH)
  if (pathname === SERVICES_ANSWER)
    return seeOther(
      servicePath(
        service,
        await answerStop(
          person,
          service,
          textOf(form, 'parada'),
          textOf(form, 'resposta'),
        ),
      ),
    )
  if (pathname === SERVICES_CREATE)
    return seeOther(
      servicePath(
        service,
        await answerCreate(
          person,
          service,
          textOf(form, 'resposta'),
          (textOf(form, 'titulos') ?? '').split(',').map(Number),
        ),
      ),
    )
  if (pathname === SERVICES_UNDO)
    return seeOther(servicePath(service, await undoSends(person, service)))
  await withPatience(syncAsked(person))
  return seeOther(servicePath(service))
}

export async function handleServiceRequest(
  request: Request,
): Promise<Response | null> {
  const { pathname } = new URL(request.url)
  const form = FORMS.find((path) => path === pathname)
  if (form) return handleForm(request, form, serverEnv())
  const service = SERVICE_IDS.find((id) =>
    [connectPath(id), callbackPath(id), disconnectPath(id)].includes(pathname),
  )
  if (service === undefined) return null
  const connection = connectionOf(service, serverEnv())
  const identity = connection && (await visitorOf(request))
  // Off, these are no addresses of the site.
  if (!connection || identity === undefined) return null
  if (!identity) return connection.handle(request, null)
  const { person } = identity
  // A child's profile connects nothing, whatever the page showed. What she had
  // from before, she may still take out.
  if (
    pathname !== disconnectPath(service) &&
    (await summaryOf(person, service))?.child !== false
  )
    return connection.handle(request, null)
  const answer = await connection.handle(request, identity, () =>
    forgetIts(person, service),
  )
  // A login with a password ends where it began.
  if (
    pathname !== disconnectPath(service) &&
    answer.headers.get('Location') === servicePath(service)
  )
    await withPatience(syncAsked(person))
  return answer
}

/** When each Pessoa may be read again as she opens the Finder: the engine
 * keeps the real time, this only spares it the question. */
const nextRead = new Map<string, number>()
const EVERY_MS = 15 * 60_000
/** From her visit to the sync (#5581): it holds the server's only thread, so
 * it starts after the page she opened. */
const AFTER_VISIT_MS = 10_000

/** She opened the Finder: a little later, reads what changed there since, and
 * sends what could not go before, at most once in 15 minutes. A restart before
 * it starts loses it until she next opens the Finder. */
export function readServicesSoon(person: string, now = Date.now()) {
  if (now < (nextRead.get(person) ?? 0)) return
  const env = serverEnv()
  if (!SERVICE_IDS.some((service) => connectionOf(service, env))) return
  nextRead.set(person, now + EVERY_MS)
  setTimeout(() => void syncServicesOf({ person }), AFTER_VISIT_MS).unref()
}
