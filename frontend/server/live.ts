import { randomUUID } from 'node:crypto'
import { defineWebSocketHandler } from 'nitro'
import { serverFetch } from 'nitro/app'

type Peer = {
  id: string
  request: Request
  send(data: string): unknown
  close(code: number): void
}
type Frame = Record<string, unknown>
type Viewing = {
  peer: Peer
  household: string
  attendees: string[]
  id: string
  state?: Frame
  reported: number
  controllers: Map<string, Controller>
}
type Controller = {
  peer: Peer
  tv: Viewing
  person: string
  approved: boolean
  active: number
  nonce?: string
}
const hosts = new Map<string, Viewing>()
const controls = new Map<string, Controller>()
const send = (peer: Peer, data: Frame) => peer.send(JSON.stringify(data))
const integer = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const idle = 30 * 60_000

function leave(peer: Peer) {
  const tv = hosts.get(peer.id)
  if (tv) {
    hosts.delete(peer.id)
    for (const c of tv.controllers.values()) reject(c.peer)
  }
  leaveController(peer)
}
function leaveController(peer: Peer) {
  const c = controls.get(peer.id)
  if (c) {
    controls.delete(peer.id)
    c.tv.controllers.delete(peer.id)
    if (hosts.has(c.tv.peer.id))
      send(c.tv.peer, { type: 'left', controller: peer.id })
  }
}
function reject(peer: Peer) {
  queues.delete(peer.id)
  leave(peer)
  peer.close(1008)
}

// Dispatch through Start so every check has a fresh Conta and DataStore read.
async function profiles(authorization: string) {
  const result = await serverFetch('/api/tv/perfis', {
    headers: { authorization },
  })
  if (!result.ok) return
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

async function member(peer: Peer, household: string, person: string) {
  if (peer.request.headers.has('authorization')) {
    if (await device(peer, household, [person], false))
      return 'Celular · ' + person
    return
  }
  return browserMember(peer, household, person)
}
async function browserMember(peer: Peer, household: string, person: string) {
  const origin = peer.request.headers.get('origin')
  const cookie = peer.request.headers.get('cookie')
  if (!origin || !cookie) return
  const result = await serverFetch('/api/tv/controle', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ household, person }),
  })
  if (result.ok) return 'Navegador · ' + person
}

async function current(c: Controller) {
  if (
    Date.now() - c.active >= (c.approved ? idle : 60_000) ||
    !(await member(c.peer, c.tv.household, c.person))
  ) {
    reject(c.peer)
    return false
  }
  return controls.get(c.peer.id) === c
}

function report(c: Controller) {
  if (!c.approved || !c.tv.state || Date.now() - c.tv.reported > 10_000) return
  c.nonce = randomUUID()
  send(c.peer, { ...c.tv.state, nonce: c.nonce })
}

async function decide(tv: Viewing, m: Frame) {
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
  if (m.type === 'ready') return { type: 'ready', generation, sample }
  if (m.type === 'state') return playingState(m)
}
const sourceNumber = (value: unknown) =>
  integer(value) && value > 0 ? value : undefined

const countdownState = (value: unknown) =>
  typeof value === 'boolean' ? value : undefined

function playingState({
  countdown,
  source,
  film,
  playing,
  position,
  duration,
  generation,
  sample,
}: Frame) {
  if (!filmId(film)) return
  if (typeof playing !== 'boolean') return
  if (![position, duration].every(integer)) return
  return {
    type: 'state',
    countdown: countdownState(countdown),
    source: sourceNumber(source),
    film,
    playing,
    position,
    duration,
    generation,
    sample,
  }
}

async function active(tv: Viewing) {
  return (
    (await device(tv.peer, tv.household, tv.attendees, true)) &&
    hosts.has(tv.peer.id)
  )
}
async function receiveTv(tv: Viewing, m: Frame) {
  if (!(await active(tv))) return reject(tv.peer)
  if (m.type === 'approve' || m.type === 'disconnect') return decide(tv, m)
  return publish(tv, m)
}
async function publish(tv: Viewing, m: Frame) {
  if (m.type === 'idle') tv.state = undefined
  else {
    tv.state = playback(m)
    if (!tv.state) return reject(tv.peer)
    tv.reported = Date.now()
  }
  const { controllers } = tv
  // Spend the previous sample before yielding for the fresh membership checks.
  await Promise.all(
    [...controllers.values()].map(async (c) => {
      c.nonce = undefined
      if (!(await current(c)) || !c.approved) return
      if (tv.state) report(c)
      else send(c.peer, { type: 'idle' })
    }),
  )
}

const transport = new Set<unknown>(['play', 'pause'])
const validSeek = ({ type, position }: Frame, state: Frame) =>
  type === 'seek' && integer(position) && position <= Number(state.duration)
function startFilm({ type, film }: Frame, { generation, sample }: Frame) {
  if (type === 'start' && filmId(film))
    return { type, film, generation, sample }
}
function episodeCommand(
  type: unknown,
  { generation, sample, countdown }: Frame,
) {
  if (type === 'next' || (type === 'cancel' && countdown))
    return { type, generation, sample }
}
function instruction(message: Frame, state: Frame) {
  if (state.type === 'ready') return startFilm(message, state)
  if (state.countdown !== undefined) return episodeCommand(message.type, state)
  return transportCommand(message, state)
}
function transportCommand(
  message: Frame,
  { generation, sample, duration }: Frame,
) {
  const { type, position } = message
  if (transport.has(type)) return { type, generation, sample }
  if (validSeek(message, { duration }))
    return { type, generation, sample, position }
}

async function deliver(c: Controller, m: Frame, basis: Frame) {
  const { tv } = c
  if (!(await active(tv))) return reject(tv.peer)
  if (!(await current(c))) return
  if (!fresh(tv, basis)) return
  apply(c, m, basis)
}
function apply(c: Controller, m: Frame, basis: Frame) {
  const { peer, tv } = c
  const action = instruction(m, basis)
  if (!action) return reject(peer)
  c.active = Date.now()
  send(tv.peer, action)
}

const matches = (c: Controller, m: Frame) =>
  Boolean(c.nonce) && c.nonce === m.nonce
const fresh = (tv: Viewing, basis: Frame) =>
  tv.state === basis && Date.now() - tv.reported < 10000
function command(c: Controller, m: Frame) {
  if (!c.approved) return reject(c.peer)
  if (!matches(c, m)) return
  c.nonce = undefined
  const { state } = c.tv
  if (state) return deliver(c, m, state)
}

function validAttendees(people: unknown): people is string[] {
  if (!Array.isArray(people) || !people.length) return false
  return (
    new Set(people).size === people.length &&
    people.every((p) => typeof p === 'string')
  )
}

async function host(peer: Peer, household: string, attendees: unknown) {
  if (!validAttendees(attendees)) return reject(peer)
  const id = await device(peer, household, attendees, true)
  if (!id) return reject(peer)
  const old = [...hosts.values()].find((tv) => tv.id === id)
  if (old) reject(old.peer)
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

async function ask(peer: Peer, tv: Viewing, person: string, label: string) {
  if (!(await active(tv))) return reject(peer)
  if (tv.controllers.size >= 12) return reject(peer)
  const controller = { peer, tv, person, approved: false, active: Date.now() }
  tv.controllers.set(peer.id, controller)
  controls.set(peer.id, controller)
  send(peer, { type: 'waiting', controller: peer.id })
  send(tv.peer, { type: 'request', controller: peer.id, label })
}

async function discover(
  peer: Peer,
  m: Frame,
  household: string,
  person: string,
) {
  const label = await member(peer, household, person)
  if (!label) return reject(peer)
  const available = [...hosts.values()].filter((h) => h.household === household)
  if (m.type === 'list')
    return send(peer, { type: 'list', ids: available.map((h) => h.id) })
  const target = available.find((h) => m.type === 'request' && h.id === m.id)
  if (!target) return reject(peer)
  return ask(peer, target, person, label)
}
function join(peer: Peer, m: Frame) {
  const { household, attendees, person } = m
  if (!householdId(household)) return reject(peer)
  if (m.type === 'host') return host(peer, household, attendees)
  if (typeof person !== 'string') return reject(peer)
  return discover(peer, m, household, person)
}
function receive(peer: Peer, m: Frame) {
  const tv = hosts.get(peer.id)
  if (tv) return receiveTv(tv, m)
  const c = controls.get(peer.id)
  if (c) return command(c, m)
  return join(peer, m)
}

const queues = new Map<string, Promise<void>>()
export default defineWebSocketHandler({
  open(peer) {
    queues.set(peer.id, Promise.resolve())
  },
  message(peer, message) {
    const previous = queues.get(peer.id)
    if (!previous) return
    const raw = message.text()
    if (raw.length > 2048) return reject(peer)
    queues.set(
      peer.id,
      previous
        .then(async () => {
          if (queues.has(peer.id)) await receive(peer, JSON.parse(raw) as Frame)
          if (!queues.has(peer.id)) leave(peer)
        })
        .catch(() => reject(peer)),
    )
  },
  close(peer) {
    queues.delete(peer.id)
    leave(peer)
  },
})
