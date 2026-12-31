import { finderQrUrl } from '@filmes/finder/finder-qr'
import { LIVE_CLOSE, type TvAccepts, type TvScreen } from '@filmes/finder/live'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import { randomUUID } from 'node:crypto'
import { defineWebSocketHandler } from 'nitro'
import { serverFetch } from 'nitro/app'
import { renderSVG } from 'uqr'
import { attemptLimit } from '#/platform/attempt-limit'
import { serverEnv } from '#/platform/server-env'
import { onAccessChange } from './access-changes'
import { CODE_LIFETIME, connectCodes } from './connect-codes'
import { panelAsk, panelFrame, skipOffer, tooLong, words } from './panel-frames'
import {
  choiceNames,
  isInput,
  isTitleAnswer,
  remoteInput,
  tvAccepts,
  tvMarks,
  tvScreen,
} from './remote-frames'
import { CALL_LIFETIME, tvCalls } from './tv-calls'

// Two kinds of TV share this socket (ADR 0014, "Live controls"). An app from
// before #3035 connects with `host` for one viewing and approves each sender.
// Since then the TV connects with `open` while Finder is on its screen, and a
// phone it remembers takes the control with no approval. A browser signed in
// to the site is one more of those phones (#3040), with an id of its login.
// The page of a TV's own browser (#4024) is a TV that says `open` too. Its
// socket sets no header, so its cookie goes with its origin to the app, which
// decides if they count (`platform/web-tv.ts`), and only for that `open`.

type Peer = {
  id: string
  request: Request
  send(data: string): unknown
  close(code: number): void
}
type Frame = Record<string, unknown>
/** A TV with Finder open, or one of before #3035 with its player open. */
type LiveTv = {
  peer: Peer
  household: string
  attendees: string[]
  id: string
  state?: Frame
  /** What its player looks for or opens, with nothing to control yet. */
  loading?: ReturnType<typeof loadingTitle>
  reported: number
  controllers: Map<string, Controller>
  /** The titles that gave their place to another (#4921), newest last, and
   * whose each was. */
  replaced?: { remote: string; title: Frame }[]
  /** What an `open` TV is and remembers, as last read; none on a `host`. */
  app?: {
    name: string
    /** What it takes beyond the first remote; an older one does not say. */
    accepts?: TvAccepts[]
    /** Where it is on the house's network, for a phone on it (#4924). */
    near?: string[]
    remotes: readonly SavedRemote[]
    /** The last list the TV was told. */
    told?: string
    /** The page of a TV's browser (#4024). */
    page: boolean
    /** Where it said it is, for the phones that connect later. */
    screen?: TvScreen
    /** Its reads and writes run one at a time: a late read must not undo a
     * claim. */
    work: Promise<unknown>
  }
}
type SavedRemote = { id: string; name: string; person: string }
type TvRemotes = {
  id: string
  household: string
  deviceName?: string
  members: string[]
  remotes: SavedRemote[]
}
/** The connection of a phone, for as long as its app is open, or of a
 * browser with the site's remote open. It becomes a `Controller` once it takes
 * a TV. */
type LiveRemote = {
  peer: Peer
  household: string
  person: string
  /** What the TVs remember: its device id, or the browser's. */
  id: string
  /** The last list of TVs it was told. */
  told?: readonly { id: string; name: string; near?: string[] }[]
}
type Report = { state: Frame; at: number }
type Controller = {
  peer: Peer
  tv: LiveTv
  person: string
  approved: boolean
  active: number
  /** One for each report it was told, with what the report said. Each is good
   * once, and the first command the TV gets spends those of everyone. */
  nonces: Map<unknown, Report>
  /** The phone's or the browser's id, on a TV that remembers it. */
  remote?: string
}
const hosts = new Map<string, LiveTv>()
const controls = new Map<string, Controller>()
const liveRemotes = new Map<string, LiveRemote>()
const codes = connectCodes()
/** Only the connection that asked for one hears of it: it ends with it. */
const calls = tvCalls<LiveRemote>()
const attempts = attemptLimit({ max: 5, windowMs: 60_000, waitMs: 60_000 })
const send = (peer: Peer, data: Frame) => peer.send(JSON.stringify(data))
const integer = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const idle = 30 * 60_000

/** The app could not answer now. It says nothing about the access, so the
 * device connects again instead of taking itself as revoked. */
class TryAgain extends Error {}

function leave(peer: Peer) {
  const tv = hosts.get(peer.id)
  if (tv) {
    hosts.delete(peer.id)
    if (tv.app) {
      codes.end(tv.id)
      leaveTv(tv)
    } else for (const c of tv.controllers.values()) reject(c.peer)
  }
  const remote = liveRemotes.get(peer.id)
  if (remote) calls.end(remote)
  liveRemotes.delete(peer.id)
  leaveController(peer)
}
/** The phones of a TV that closed stay connected, and hear that it left. The
 * ones in control hear it now: the TV may be back before `tellPhones` looks,
 * and an unchanged list would leave them a remote of nothing. */
function leaveTv(tv: LiveTv) {
  for (const id of tv.controllers.keys()) {
    controls.delete(id)
    const remote = liveRemotes.get(id)
    if (remote?.told)
      sayTvs(
        remote,
        remote.told.filter((t) => t.id !== tv.id),
      )
  }
  tv.controllers.clear()
  tellLiveRemotes(tv.household)
}
function leaveController(peer: Peer) {
  const c = controls.get(peer.id)
  if (c) {
    controls.delete(peer.id)
    c.tv.controllers.delete(peer.id)
    if (!hosts.has(c.tv.peer.id)) return
    if (c.tv.app) tellRemotes(c.tv)
    else send(c.tv.peer, { type: 'left', controller: peer.id })
  }
}
/** Why a frame or a connection was dropped. Only the kind: a frame can hold a
 * PIN or what someone watches. */
const dropped = (kind: string) => console.warn('Live control dropped:', kind)
function reject(peer: Peer, code: number = LIVE_CLOSE.revoked) {
  queues.delete(peer.id)
  leave(peer)
  peer.close(code)
}

/** Whether the app gave the access; it throws when it could not say. */
function answered(result: Response) {
  if (result.ok) return true
  if (result.status === 429 || result.status >= 500) throw new TryAgain()
  return false
}

// Dispatch through Start so every check has a fresh Conta and DataStore read.
async function profiles(authorization: string) {
  const result = await serverFetch('/api/tv/perfis', {
    headers: { authorization },
  })
  if (!answered(result)) return
  return (await result.json()) as {
    id: string
    target: boolean
    household: string
    profiles: { person: string; locked?: boolean }[]
  }
}
async function device(
  peer: Peer,
  household: string,
  people: string[],
  target: boolean,
) {
  const authorization = peer.request.headers.get('authorization')
  if (!authorization) return
  const grant = await profiles(authorization)
  if (!grant) return
  return validDevice(grant, household, people, target) ? grant.id : undefined
}
function validDevice(
  grant: NonNullable<Awaited<ReturnType<typeof profiles>>>,
  household: string,
  people: string[],
  target: boolean,
) {
  return (
    grant.target === target &&
    grant.household === household &&
    people.every((id) =>
      grant.profiles.some((p) => !p.locked && p.person === id),
    )
  )
}

/** The id of a browser signed in as `person`, a member of the Casa. */
async function browserOf(peer: Peer, household: string, person: string) {
  const origin = peer.request.headers.get('origin')
  const cookie = peer.request.headers.get('cookie')
  if (!origin || !cookie) return
  const result = await serverFetch('/api/tv/controle', {
    method: 'POST',
    headers: {
      origin,
      cookie,
      'content-type': 'application/json',
      // A socket has no page to say whose it is: the frame says it.
      [PAGE_PROFILE]: person,
    },
    body: JSON.stringify({ household, person }),
  })
  if (answered(result)) return ((await result.json()) as { id: string }).id
}

/** The id of a phone or a browser of the Casa whose `person` is still in it.
 * A profile with a PIN counts: the phone acts as the TV's own remote, and the
 * TV still asks for the PIN. */
async function remoteId(peer: Peer, household: string, person: string) {
  const authorization = peer.request.headers.get('authorization')
  if (!authorization) return browserOf(peer, household, person)
  const grant = await profiles(authorization)
  if (!grant || grant.target || grant.household !== household) return
  return grant.profiles.some((p) => p.person === person) ? grant.id : undefined
}

/** A report, or a command on it, is dropped once older than this. */
const REPORT_MS = 10_000
const recent = (at: number) => Date.now() - at < REPORT_MS

async function current(c: Controller) {
  if (c.remote !== undefined) return remembered(c)
  if (
    Date.now() - c.active >= (c.approved ? idle : 60_000) ||
    !(await device(c.peer, c.tv.household, [c.person], false))
  ) {
    reject(c.peer)
    return false
  }
  return controls.get(c.peer.id) === c
}

/** For Ver aqui (#3767), which asks first when others watch: whether she is
 * one of them, and no name. */
const watches = ({ tv, person }: Controller) =>
  tv.app?.accepts?.includes('here') && { mine: tv.attendees.includes(person) }
function report(c: Controller) {
  const { state, reported: at } = c.tv
  if (!c.approved || !state || !recent(at)) return
  for (const [old, told] of c.nonces) if (!recent(told.at)) c.nonces.delete(old)
  const nonce = randomUUID()
  c.nonces.set(nonce, { state, at })
  const told = { ...state, ...watches(c), nonce }
  const { loading } = c.tv
  send(
    c.peer,
    loading ? { type: 'idle', loading: { ...loading, held: told } } : told,
  )
}

async function decide(tv: LiveTv, m: Frame) {
  const c = tv.controllers.get(String(m.controller))
  if (!c) return
  if (m.type === 'disconnect') return reject(c.peer)
  return approve(c)
}
async function approve(c: Controller) {
  if (c.approved) return
  if (await current(c)) {
    c.approved = true
    c.active = Date.now()
    report(c)
  }
}

const filmId = (value: unknown) =>
  typeof value === 'string' && /^tt\d{7,12}$/.test(value)
const householdId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9-]+$/.test(value)
function playback(m: Frame) {
  const { generation, sample } = m
  if (![generation, sample].every(integer)) return
  if (m.type === 'ready')
    return { type: 'ready', generation, sample, loading: loadingTitle(m) }
  if (m.type === 'state') return playingState(m)
}
const sourceNumber = (value: unknown) =>
  integer(value) && value > 0 ? value : undefined

const optionKeys = {
  source: 'sources',
  audio: 'audio',
  subtitles: 'subtitles',
} as const
function options(value: unknown) {
  return Array.isArray(value)
    ? value.filter((v) => sourceNumber(v)).slice(0, 64)
    : undefined
}
function episodeFields(m: Frame) {
  if ([m.episodeId, m.season, m.episode].every((v) => v === undefined))
    return {}
  if (filmId(m.episodeId) && [m.season, m.episode].every(sourceNumber))
    return { episodeId: m.episodeId, season: m.season, episode: m.episode }
}
/** The first 12 buttons of the loading screen; the last one, which leaves it,
 * is never the one cut. */
function loadingChoices(m: Frame) {
  const names = choiceNames(m.choices)
  return names && names.length > 12
    ? [...names.slice(0, 11), ...names.slice(-1)]
    : names
}
/** The title the player looks for or opens, as the phones hear it. */
function loadingTitle({ loading }: Frame) {
  if (typeof loading !== 'object' || loading === null) return
  const { film, ...m } = loading as Frame
  const target = episodeFields(m)
  if (target && filmId(film))
    return {
      film,
      ...target,
      choices: loadingChoices(m),
      pick: words(m.pick),
    }
}
/** The film that waits for its only file (#6050): the phones control it with
 * the loading screen's buttons beside. */
function heldFilm(m: Frame) {
  const { held } = (loadingTitle(m) ? m.loading : {}) as Frame
  if (typeof held !== 'object' || held === null) return
  const state = held as Frame
  return state.type === 'state' ? playback(state) : undefined
}
/** Where a title goes on from (#3768), in ms. */
const place = ({ position }: Frame) => (integer(position) ? { position } : {})
function playbackOptions(m: Frame) {
  return {
    ...episodeFields(m),
    countdown: typeof m.countdown === 'boolean' ? m.countdown : undefined,
    sources: options(m.sources),
    audio: options(m.audio),
    subtitles: options(m.subtitles),
    sourceNames: choiceNames(m.sourceNames),
    audioNames: choiceNames(m.audioNames),
    subtitleNames: choiceNames(m.subtitleNames),
    skip: skipOffer(m.skip),
    pick: words(m.pick),
    selectedAudio: sourceNumber(m.selectedAudio),
    selectedSubtitles: integer(m.selectedSubtitles)
      ? m.selectedSubtitles
      : undefined,
    hasNext: m.hasNext === true ? true : undefined,
    buffering: m.buffering === true ? true : undefined,
  }
}
function playingState({
  source,
  film,
  playing,
  position,
  duration,
  generation,
  sample,
  ...details
}: Frame) {
  if (!filmId(film)) return
  if (typeof playing !== 'boolean') return
  if (![position, duration].every(integer)) return
  return {
    type: 'state',
    source: sourceNumber(source),
    ...playbackOptions(details),
    film,
    playing,
    position,
    duration,
    generation,
    sample,
  }
}

/** A connected phone still in the Casa, and still on the TV's list. */
async function remembered(c: Controller) {
  const id = await remoteId(c.peer, c.tv.household, c.person)
  if (id === undefined || id !== c.remote) {
    reject(c.peer)
    return false
  }
  return controls.get(c.peer.id) === c
}

async function active(tv: LiveTv) {
  if (tv.app) return (await changeRemotes(tv, {})) && hosts.has(tv.peer.id)
  return (
    (await device(tv.peer, tv.household, tv.attendees, true)) &&
    hosts.has(tv.peer.id)
  )
}
async function receiveTv(tv: LiveTv, m: Frame) {
  if (!(await active(tv))) return reject(tv.peer)
  if (tv.app) return receiveApp(tv, m)
  if (m.type === 'approve' || m.type === 'disconnect') return decide(tv, m)
  return publish(tv, m)
}
async function publish(tv: LiveTv, m: Frame) {
  tv.loading = m.type === 'idle' ? loadingTitle(m) : undefined
  tv.state = m.type === 'idle' ? heldFilm(m) : playback(m)
  if (tv.state) tv.reported = Date.now()
  else if (m.type !== 'idle') return reject(tv.peer)
  await tellControllers(tv, show)
}
/** Says something to each controller of the TV that still may hear it. */
async function tellControllers(tv: LiveTv, tell: (c: Controller) => unknown) {
  await Promise.all(
    [...tv.controllers.values()].map(async (c) => {
      // One phone that cannot be checked now does not close the TV.
      const allowed = await current(c).catch(() =>
        reject(c.peer, LIVE_CLOSE.again),
      )
      if (allowed && c.approved) tell(c)
    }),
  )
}
function showScreen(tv: LiveTv, screen?: TvScreen) {
  if (!tv.app || !screen) return
  tv.app.screen = screen
  return tellControllers(tv, (c) => send(c.peer, screen))
}
function show(c: Controller) {
  if (c.tv.state) report(c)
  else send(c.peer, { type: 'idle', loading: c.tv.loading })
}

const transport = new Set<unknown>(['play', 'pause'])
const validSeek = ({ type, position }: Frame, state: Frame) =>
  type === 'seek' && integer(position) && position <= Number(state.duration)
const castType = (state: Frame) =>
  state.type === 'ready' ? 'start' : 'replace'
function cast(m: Frame, state: Frame) {
  const type = castType(state)
  if (m.type !== type) return
  const target = episodeFields(m)
  if (target && filmId(m.film))
    return { type, film: m.film, ...target, ...place(m) }
}
const choiceType = (type: unknown): type is keyof typeof optionKeys =>
  typeof type === 'string' && Object.hasOwn(optionKeys, type)
function choice({ type, value }: Frame, state: Frame) {
  if (!choiceType(type) || !integer(value)) return
  const available = state[optionKeys[type]]
  if (isAvailable(available, type, value)) return { type, value }
}
function isAvailable(list: unknown, type: string, value: number) {
  if (!Array.isArray(list)) return false
  return list.includes(value) || (type === 'subtitles' && value === 0)
}
function offer(type: unknown, state: Frame) {
  if (type === 'next' || (type === 'cancel' && state.countdown)) return { type }
}
const nextCommand = (state: Frame) =>
  state.hasNext ? { type: 'next' } : undefined
function playbackCommand(m: Frame, state: Frame) {
  const { type, position } = m
  if (transport.has(type)) return { type }
  if (validSeek(m, state)) return { type, position }
  if (type === 'next') return nextCommand(state)
  return choice(m, state)
}
function instruction(m: Frame, state: Frame) {
  if (state.type === 'ready' || m.type === 'replace') return cast(m, state)
  if (state.countdown !== undefined) return offer(m.type, state)
  return playbackCommand(m, state)
}

/** What a report is of. While it is the same, a command on one report is good
 * on the next: the TV says another every 2.5 s and on each change, and one that
 * crosses a press must not undo it (#4138). */
const SAME = ['type', 'generation', 'film', 'episodeId', 'countdown'] as const
const goesOn = (seen: Frame, state: Frame) =>
  SAME.every((field) => seen[field] === state[field])

async function deliver(c: Controller, m: Frame, seen: Report) {
  const { tv } = c
  if (!(await active(tv))) return reject(tv.peer)
  if (!(await current(c))) return
  // None once another command spent the report.
  const { state } = tv
  if (!state || !recent(tv.reported) || !recent(seen.at)) return
  if (goesOn(seen.state, state)) apply(c, m, seen.state, state)
}
/** Does what `m` asks on what was `seen`, over the last thing the TV said. */
function apply(c: Controller, m: Frame, seen: Frame, basis: Frame) {
  const { peer, tv } = c
  const action = instruction(m, seen)
  if (!action) return c.remote === undefined ? reject(peer) : undefined
  if (m.type === 'start' || m.type === 'replace') sendsAnother(c)
  c.active = Date.now()
  tv.state = undefined
  for (const each of tv.controllers.values()) each.nonces.clear()
  send(tv.peer, {
    ...action,
    ...(m.type === 'start' || m.type === 'replace'
      ? { chooser: c.person, controller: c.remote ?? peer.id }
      : {}),
    generation: basis.generation,
    sample: basis.sample,
  })
}

/** A key, a volume step or a text (#3036). It has no sample: the last one
 * wins. The phone and the TV are checked again for each. */
async function press(c: Controller, m: Frame) {
  const input = remoteInput(m)
  if (input) await pass(c, input)
}
/** What this remote lost on the TV is not about the title it sends now. */
function sendsAnother({ tv, remote }: Controller) {
  tv.replaced = tv.replaced?.filter((lost) => lost.remote !== remote)
}
/** A title for a TV with nothing open (#3037), or over what it has, once its
 * sender said yes (#4921). It names the phone and its Pessoa, for the TV to
 * ask when someone else is chosen on it. */
async function sendTitle(c: Controller, { film, ...m }: Frame) {
  const target = episodeFields(m)
  if (!target || !filmId(film)) return
  const { person: chooser, remote: controller } = c
  sendsAnother(c)
  const replaces =
    m.replace === true && c.tv.app?.accepts?.includes('replace') === true
  const waits = m.wait === true && c.tv.app?.accepts?.includes('wait') === true
  await pass(c, {
    type: 'title',
    ...(replaces && { replace: true }),
    ...(waits && { wait: true }),
    film,
    ...target,
    ...place(m),
    chooser,
    controller,
  })
}
/** The title's picture is on this remote (#3767): the TV lets go of it. */
async function sayHere(c: Controller, { film, ...m }: Frame) {
  const target = episodeFields(m)
  if (!target || !filmId(film) || !c.tv.app?.accepts?.includes('here')) return
  await pass(c, { type: 'here', film, ...target, controller: c.remote })
}
/** A panel of the TV's player, or a row of it (#3765). The TV answers to the
 * remote that asked, so the frame names it. */
async function askPanel(c: Controller, m: Frame) {
  const ask = panelAsk(m)
  if (ask) await pass(c, { ...ask, controller: c.remote })
}
async function pass(c: Controller, frame: Frame) {
  const { tv } = c
  const [open, allowed] = await Promise.all([active(tv), current(c)])
  if (!open) return reject(tv.peer)
  if (allowed) send(tv.peer, frame)
}
/** What the TV did with the title goes to the phone that sent it. */
function answerTitle(tv: LiveTv, { controller, answer }: Frame) {
  if (isTitleAnswer(answer))
    return answerTo(tv, controller, { type: 'title', answer })
}

/** To the phone or the browser the TV answers, and no other. */
const answerTo = (tv: LiveTv, controller: unknown, frame: Frame) =>
  tellControllers(tv, (c) => {
    if (c.remote === controller) send(c.peer, frame)
  })
function showPanel(tv: LiveTv, m: Frame) {
  const panel = panelFrame(m)
  if (panel) return answerTo(tv, m.controller, panel)
  dropped('panel malformed')
}
/** What the TV answers to the one remote it names. */
const answers = new Map<unknown, (tv: LiveTv, m: Frame) => unknown>([
  ['title', answerTitle],
  ['panel', showPanel],
  ['here', (tv, m) => answerTo(tv, m.controller, { type: 'here' })],
  ['replaced', gavePlace],
])
/** More than one pass of a TV replaces. */
const MOST_REPLACED = 12
/** The title of a remote gave its place to another one. Every connection of
 * that device hears it, since the page that sent it may not be the one in
 * control by now. */
function gavePlace(tv: LiveTv, { controller, film, ...m }: Frame) {
  const target = episodeFields(m)
  if (typeof controller !== 'string' || !target || !filmId(film)) return
  const lost = { remote: controller, title: { film, ...target } }
  tv.replaced = [...(tv.replaced ?? []), lost].slice(-MOST_REPLACED)
  for (const remote of liveRemotes.values())
    if (remote.id === controller && remote.household === tv.household)
      enqueue(remote.peer, () => tellTvs(remote, true))
}

function command(c: Controller, m: Frame) {
  if (!c.approved) return reject(c.peer)
  const seen = c.nonces.get(m.nonce)
  if (!seen) return
  c.nonces.delete(m.nonce)
  return deliver(c, m, seen)
}

function validAttendees(people: unknown): people is string[] {
  if (!Array.isArray(people) || !people.length) return false
  return (
    new Set(people).size === people.length &&
    people.every((p) => typeof p === 'string')
  )
}

/** One connection per TV: the newer one stands. A page hears that it was
 * taken: open in two tabs, each would come back over the other. */
function replaceTv(id: string) {
  const old = [...hosts.values()].find((tv) => tv.id === id)
  if (old) reject(old.peer, old.app?.page ? LIVE_CLOSE.taken : undefined)
}

async function host(peer: Peer, household: string, attendees: unknown) {
  if (!validAttendees(attendees)) return reject(peer)
  const id = await device(peer, household, attendees, true)
  if (!id) return reject(peer)
  replaceTv(id)
  hosts.set(peer.id, {
    peer,
    household,
    attendees,
    id,
    reported: 0,
    controllers: new Map(),
  })
  send(peer, { type: 'hosting', id })
}

async function ask(peer: Peer, tv: LiveTv, person: string) {
  if (!(await active(tv))) return reject(peer)
  if (tv.controllers.size >= 12) return reject(peer)
  const controller = {
    peer,
    tv,
    person,
    approved: false,
    active: Date.now(),
    nonces: new Map<unknown, Report>(),
  }
  tv.controllers.set(peer.id, controller)
  controls.set(peer.id, controller)
  send(peer, { type: 'waiting', controller: peer.id })
  const label = 'Celular · ' + person
  send(tv.peer, { type: 'request', controller: peer.id, label })
}

// The TV with Finder open, and the phones it remembers (#3035).

/** Reads what the TV remembers, after `change`, and applies it. False when
 * the TV no longer has access to its Casa. */
function changeRemotes(tv: LiveTv, change: object) {
  const { app } = tv
  if (!app) return Promise.resolve(false)
  const run = async () => {
    const saved = await savedRemotes(tv.peer, change)
    if (saved?.id !== tv.id || saved.household !== tv.household) return false
    if (hosts.get(tv.peer.id) === tv) applyRemotes(tv, app, saved)
    return true
  }
  const result = app.work.then(run, run)
  app.work = result.catch(() => {})
  return result
}
/** What proves a TV that says `open`: its bearer, or what the browser sent
 * with the handshake of its page. Nothing else on this socket reads that
 * cookie: the site of the same computer has it too. */
function tvAccess({
  request: { headers },
}: Peer): Record<string, string> | undefined {
  const authorization = headers.get('authorization')
  if (authorization) return { authorization }
  const origin = headers.get('origin')
  const cookie = headers.get('cookie')
  if (origin && cookie) return { origin, cookie, 'x-finder-device': 'web-tv' }
}
const isPage = ({ request }: Peer) => !request.headers.has('authorization')
async function savedRemotes(peer: Peer, change: object) {
  const access = tvAccess(peer)
  if (!access) return
  const result = await serverFetch('/api/tv/controles', {
    method: 'POST',
    headers: { ...access, 'content-type': 'application/json' },
    body: JSON.stringify(change),
  })
  if (answered(result)) return (await result.json()) as TvRemotes
}
function applyRemotes(
  tv: LiveTv,
  app: NonNullable<LiveTv['app']>,
  { remotes, members, ...saved }: TvRemotes,
) {
  app.remotes = remotes
  app.name = tvName(saved)
  const inCasa = new Set(members)
  // Someone watching left the Casa: this viewing is no longer controlled.
  if (tv.attendees.some((person) => !inCasa.has(person))) endViewing(tv)
  for (const c of tv.controllers.values())
    if (!remotes.some((r) => r.id === c.remote))
      reject(c.peer, LIVE_CLOSE.forgotten)
  tellRemotes(tv)
  tellLiveRemotes(tv.household)
}
const tvName = ({ id, deviceName }: Pick<TvRemotes, 'id' | 'deviceName'>) =>
  deviceName ?? 'TV ' + id.slice(-4).toUpperCase()

function endViewing(tv: LiveTv) {
  tv.attendees = []
  tv.state = undefined
  tv.loading = undefined
  for (const c of tv.controllers.values()) {
    c.nonces.clear()
    send(c.peer, { type: 'idle' })
  }
}

const connected = (tv: LiveTv) =>
  (tv.app?.remotes ?? []).map(({ id, name }) => ({
    id,
    name,
    connected: [...tv.controllers.values()].some((c) => c.remote === id),
  }))
/** Tells the TV its phones when they change: one came, left or was renamed. */
function tellRemotes(tv: LiveTv) {
  const { app } = tv
  // Before `opened` there is nothing to change.
  if (app?.told === undefined) return
  const remotes = connected(tv)
  const told = JSON.stringify(remotes)
  if (told === app.told) return
  app.told = told
  send(tv.peer, { type: 'remotes', remotes })
}

async function openTv(peer: Peer, household: string, m: Frame) {
  const saved = await savedRemotes(peer, {})
  if (saved?.household !== household) return reject(peer)
  // It may have closed while the app answered.
  if (!queues.has(peer.id)) return
  replaceTv(saved.id)
  const { remotes } = saved
  const app: NonNullable<LiveTv['app']> = {
    name: tvName(saved),
    accepts: tvAccepts(m.accepts),
    near: tvMarks(m.near),
    page: isPage(peer),
    remotes,
    work: Promise.resolve(),
  }
  const tv: LiveTv = {
    peer,
    household,
    attendees: [],
    id: saved.id,
    reported: 0,
    controllers: new Map(),
    app,
  }
  hosts.set(peer.id, tv)
  const list = connected(tv)
  app.told = JSON.stringify(list)
  send(peer, { type: 'opened', id: tv.id, remotes: list })
  tellLiveRemotes(household)
}

/** The end of what played, or a report of a player with Presentes. */
const isReport = (tv: LiveTv, m: Frame) =>
  m.type === 'idle' || (tv.attendees.length > 0 && playback(m))
function receiveApp(tv: LiveTv, m: Frame) {
  if (m.type === 'invite') return invite(tv)
  if (m.type === 'forget' && typeof m.remote === 'string')
    return forget(tv, m.remote)
  if (m.type === 'viewing') return startViewing(tv, m.attendees)
  if (m.type === 'screen') return showScreen(tv, tvScreen(m))
  if (m.type === 'called') return answerCall(tv, m.code)
  const answer = answers.get(m.type)
  if (answer) return answer(tv, m)
  if (isReport(tv, m)) return publish(tv, m)
}
function forget(tv: LiveTv, remote: string) {
  codes.forget(tv.id, remote)
  return changeRemotes(tv, { forget: remote })
}
function invite(tv: LiveTv) {
  const code = codes.issue(tv.id, tv.household)
  const origin = process.env.APP_ORIGIN ?? new URL(tv.peer.request.url).origin
  const url = finderQrUrl({ kind: 'control', code }, origin)
  send(tv.peer, {
    type: 'invite',
    code,
    url,
    // The app draws its own.
    qrSvg: tv.app?.page ? renderSVG(url) : undefined,
    expiresIn: CODE_LIFETIME,
  })
}
/** The player opened for these Presentes; for none, it closed. */
function startViewing(tv: LiveTv, attendees: unknown) {
  endViewing(tv)
  if (validAttendees(attendees)) tv.attendees = attendees
}

/** The open TVs that remember the phone. */
const tvsOf = (remote: LiveRemote) =>
  [...hosts.values()].flatMap(({ id, household, app }) =>
    household === remote.household &&
    app?.remotes.some((r) => r.id === remote.id)
      ? [{ id, name: app.name, near: app.near }]
      : [],
  )
function tellLiveRemotes(household: string) {
  for (const remote of liveRemotes.values())
    if (remote.household === household && remote.told !== undefined)
      enqueue(remote.peer, () => tellTvs(remote))
}
/** Tells the phone its TVs, when they changed or it `asked`. */
async function tellTvs(remote: LiveRemote, asked = false) {
  if (!asked && JSON.stringify(tvsOf(remote)) === JSON.stringify(remote.told))
    return
  if (!(await checkRemote(remote))) return
  sayTvs(remote, tvsOf(remote))
}
function sayTvs(remote: LiveRemote, tvs: NonNullable<LiveRemote['told']>) {
  remote.told = tvs
  // Beside them, that the site casts to a Chromecast (#4030).
  const cast = serverEnv().FILMES_CAST_RECEIVER ? true : undefined
  // One each, as the page looks for the one it sent.
  const lost = lostBy(remote, tvs)
  for (const replaced of lost.length ? lost : [undefined])
    send(remote.peer, { type: 'tvs', tvs, cast, replaced })
}
const lostBy = ({ id }: LiveRemote, tvs: NonNullable<LiveRemote['told']>) =>
  [...hosts.values()]
    .filter((tv) => tvs.some((each) => each.id === tv.id))
    .flatMap(({ replaced = [] }) => replaced)
    .filter(({ remote }) => remote === id)
    .map(({ title }) => title)
async function checkRemote(remote: LiveRemote) {
  const { peer, household, person } = remote
  if ((await remoteId(peer, household, person)) === remote.id)
    return liveRemotes.get(peer.id) === remote
  reject(peer)
  return false
}

async function joinRemote(
  peer: Peer,
  m: Frame,
  household: string,
  person: string,
) {
  const id = await remoteId(peer, household, person)
  if (id === undefined) return reject(peer)
  if (!queues.has(peer.id)) return
  const remote: LiveRemote = { peer, household, person, id }
  liveRemotes.set(peer.id, remote)
  if (m.type === 'claim') await claim(remote, m.code)
  if (liveRemotes.has(peer.id)) await tellTvs(remote, true)
}
/** The scan is the consent: the TV showed the code, and the phone is of the
 * same Casa. The phone that missed the answer says its code again. */
async function claim(remote: LiveRemote, code: unknown) {
  const refuse = (reason: string) =>
    send(remote.peer, { type: 'refused', reason })
  if (typeof code !== 'string' || attempts.waiting(remote.id, Date.now()))
    return refuse('invalid')
  const claimed = codes.claim(code, remote.household, remote.id)
  if ('refused' in claimed) {
    attempts.wrong(remote.id, Date.now())
    return refuse(claimed.refused)
  }
  const tv = [...hosts.values()].find((h) => h.app && h.id === claimed.tv)
  if (!tv) return refuse('expired')
  const remember = { phone: remote.id, person: remote.person }
  try {
    if (!(await changeRemotes(tv, { remember }))) return refuse('invalid')
  } catch (error) {
    if (claimed.first) codes.restore(code)
    throw error
  }
  if (claimed.first) tellClaimed(tv, code, remote.id)
  attach(remote, tv)
}
/** The TV shows another code only when its own was spent. */
function tellClaimed(tv: LiveTv, code: string, remote: string) {
  const name = tv.app?.remotes.find((r) => r.id === remote)?.name
  if (hosts.has(tv.peer.id)) send(tv.peer, { type: 'claimed', code, name })
}
/** Whether the phone is one of those the TV remembers. */
const remembers = ({ app }: LiveTv, { id }: LiveRemote) =>
  app?.remotes.some((r) => r.id === id) === true
async function control(remote: LiveRemote, id: unknown) {
  const tv = [...hosts.values()].find(
    (h) => h.app && h.id === id && h.household === remote.household,
  )
  if (tv && !(await active(tv))) reject(tv.peer)
  else if (tv && remembers(tv, remote) && canAttach(remote))
    return attach(remote, tv)
  // It closed, or forgot this phone: the list says which are left.
  return tellTvs(remote, true)
}
/** The TV a phone opened gave the code back (#4924): that ties the two, and
 * never a name. It is spent whatever comes of it. Whoever sent it was let in by
 * Google's own code on that TV's screen, so the TV remembers it as one that
 * read its QR; one it removed since needs the QR. */
async function answerCall(tv: LiveTv, code: unknown) {
  const call = calls.spend(code)
  if (!call) return dropped('call unknown or old')
  const { remote } = call
  if (!(await checkRemote(remote))) return
  const refuse = (reason: 'household' | 'forgotten') =>
    send(remote.peer, { type: 'uncalled', reason })
  if (remote.household !== tv.household) return refuse('household')
  if (!remembers(tv, remote)) {
    if (call.tv === tv.id) return refuse('forgotten')
    const remember = { phone: remote.id, person: remote.person }
    if (!(await changeRemotes(tv, { remember }))) return reject(tv.peer)
  }
  // It gave up or left while the app answered.
  if (!bothHere(remote, tv)) return
  send(remote.peer, { type: 'called', tv: tv.id, name: tv.app?.name })
  attach(remote, tv)
}
const canAttach = (remote: LiveRemote) =>
  liveRemotes.get(remote.peer.id) === remote
const bothHere = (remote: LiveRemote, tv: LiveTv) =>
  canAttach(remote) && hosts.has(tv.peer.id)
function attach(remote: LiveRemote, tv: LiveTv) {
  const { peer, id, person } = remote
  if (!bothHere(remote, tv)) return
  // The same phone again, over a connection that is dead or about to be, or
  // another tab of the same browser.
  for (const c of tv.controllers.values())
    if (c.remote === id && c.peer !== peer) reject(c.peer, LIVE_CLOSE.taken)
  leaveController(peer)
  const c = {
    peer,
    tv,
    person,
    approved: true,
    active: Date.now(),
    nonces: new Map<unknown, Report>(),
    remote: id,
  }
  tv.controllers.set(peer.id, c)
  controls.set(peer.id, c)
  const { name, accepts } = tv.app ?? {}
  send(peer, { type: 'connected', tv: tv.id, name, accepts })
  if (tv.app?.screen) send(peer, tv.app.screen)
  show(c)
  tellRemotes(tv)
}
/** What a phone says about itself; the rest goes to the TV it controls. */
const aboutRemote = new Set<unknown>(['watch', 'claim', 'control', 'call'])
/** The Pessoa the phone acts as now, its control included. */
function actAs(remote: LiveRemote, person: unknown) {
  if (typeof person !== 'string') return
  remote.person = person
  const c = controls.get(remote.peer.id)
  if (c) c.person = person
}
/** Sair do controle: the TV ends what it plays as this remote's Pessoa. One
 * that only disconnects may be a page that closed, and the film goes on. */
function release(c: Controller) {
  send(c.tv.peer, { type: 'left', controller: c.remote })
  leaveController(c.peer)
}
function receiveRemote(remote: LiveRemote, m: Frame) {
  if (m.type === 'hangUp') return calls.end(remote)
  if (aboutRemote.has(m.type)) return answerRemote(remote, m)
  const c = controls.get(remote.peer.id)
  if (!c) return
  if (m.type === 'release') return release(c)
  if (m.type === 'title') return sendTitle(c, m)
  if (m.type === 'here') return sayHere(c, m)
  if (m.type === 'panel') return askPanel(c, m)
  return isInput(m) ? press(c, m) : command(c, m)
}
async function answerRemote(remote: LiveRemote, m: Frame) {
  actAs(remote, m.person)
  if (!(await checkRemote(remote))) return
  if (m.type === 'control') return control(remote, m.id)
  if (m.type === 'call')
    return send(remote.peer, {
      type: 'call',
      code: calls.issue(remote, m.tv),
      expiresIn: CALL_LIFETIME,
    })
  if (m.type === 'claim') await claim(remote, m.code)
  if (canAttach(remote)) await tellTvs(remote, true)
}

/** A device removed on the site, or a Pessoa who left, while nothing is being
 * sent: every open connection is checked again now and then. */
const CHECK_EVERY = 15_000
/** The ones of `household`, or all of them. */
function checkOpen(household?: string) {
  const asked = (casa: string) => household === undefined || casa === household
  for (const tv of hosts.values())
    if (tv.app && asked(tv.household))
      enqueue(tv.peer, async () => {
        if (!(await stillOpen(active(tv)))) reject(tv.peer)
      })
  for (const remote of liveRemotes.values())
    if (asked(remote.household))
      enqueue(remote.peer, () => stillOpen(checkRemote(remote)))
}
/** Nothing is being delivered: an app that cannot answer now closes nobody. */
const stillOpen = (check: Promise<unknown>) =>
  check.catch((error) => {
    if (error instanceof TryAgain) return true
    throw error
  })
setInterval(() => checkOpen(), CHECK_EVERY).unref()
onAccessChange(checkOpen)

async function discover(
  peer: Peer,
  m: Frame,
  household: string,
  person: string,
) {
  // Only a phone: the site's remote connects by the TV's code.
  if (!(await device(peer, household, [person], false))) return reject(peer)
  // Only the TVs that can still approve a sender.
  const available = [...hosts.values()].filter(
    (h) => h.household === household && !h.app,
  )
  if (m.type === 'list')
    return send(peer, { type: 'list', ids: available.map((h) => h.id) })
  const target = available.find((h) => m.type === 'request' && h.id === m.id)
  if (!target) return reject(peer)
  return ask(peer, target, person)
}
function join(peer: Peer, m: Frame) {
  const { household, attendees, person } = m
  if (!householdId(household)) return reject(peer)
  if (m.type === 'host') return host(peer, household, attendees)
  if (m.type === 'open') return openTv(peer, household, m)
  if (typeof person !== 'string') return reject(peer)
  if (m.type === 'watch' || m.type === 'claim')
    return joinRemote(peer, m, household, person)
  return discover(peer, m, household, person)
}
function receive(peer: Peer, m: Frame) {
  const tv = hosts.get(peer.id)
  if (tv) return receiveTv(tv, m)
  const remote = liveRemotes.get(peer.id)
  if (remote) return receiveRemote(remote, m)
  const c = controls.get(peer.id)
  if (c) return command(c, m)
  return join(peer, m)
}

const queues = new Map<string, Promise<void>>()
/** One thing at a time for each connection. A failure never says what the
 * frame held: it can be a PIN. */
function enqueue(peer: Peer, work: () => unknown) {
  const previous = queues.get(peer.id)
  if (!previous) return
  queues.set(
    peer.id,
    previous
      .then(async () => {
        if (queues.has(peer.id)) await work()
        if (!queues.has(peer.id)) leave(peer)
      })
      .catch((error: unknown) => {
        const again = error instanceof TryAgain
        dropped(again ? 'access not checked' : (error as Error).name)
        reject(peer, again ? LIVE_CLOSE.again : undefined)
      }),
  )
}
function overlong(peer: Peer) {
  dropped('frame too long')
  reject(peer)
}
export default defineWebSocketHandler({
  open(peer) {
    queues.set(peer.id, Promise.resolve())
  },
  message(peer, message) {
    if (!queues.has(peer.id)) return
    const raw = message.text()
    const fromTv = Boolean(hosts.get(peer.id)?.app)
    if (tooLong(raw.length, fromTv, 'panel')) return overlong(peer)
    enqueue(peer, () => {
      const m = JSON.parse(raw) as Frame
      if (tooLong(raw.length, fromTv, m.type)) return overlong(peer)
      return receive(peer, m)
    })
  },
  close(peer) {
    queues.delete(peer.id)
    leave(peer)
  },
})
