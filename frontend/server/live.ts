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
async function device(
  peer: Peer,
  household: string,
  people: string[],
  target: boolean,
) {
  const authorization = peer.request.headers.get('authorization')
  if (
    !authorization ||
    !people.length ||
    new Set(people).size !== people.length
  )
    return
  const result = await serverFetch('/api/tv/perfis', {
    headers: { authorization },
  })
  if (!result.ok) return
  const grant = (await result.json()) as {
    id: string
    target: boolean
    household: string
    profiles: { person: string }[]
  }
  if (
    grant.target === target &&
    grant.household === household &&
    people.every((id) => grant.profiles.some((p) => p.person === id))
  )
    return grant.id
}

async function member(peer: Peer, household: string, person: string) {
  if (peer.request.headers.has('authorization')) {
    if (await device(peer, household, [person], false))
      return 'Celular · ' + person
    return
  }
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

async function receiveTv(tv: Viewing, m: Frame) {
  const { peer, controllers } = tv
  if (!(await device(peer, tv.household, tv.attendees, true)))
    return reject(peer)
  if (!hosts.has(peer.id)) return
  if (m.type === 'approve' || m.type === 'disconnect') {
    const c = controllers.get(String(m.controller))
    if (!c) return
    if (m.type === 'disconnect') return reject(c.peer)
    if (!c.approved && (await current(c))) {
      c.approved = true
      c.active = Date.now()
      report(c)
    }
    return
  }
  if (m.type === 'state') {
    const { film, playing, position, duration, generation, sample } = m
    if (
      typeof film !== 'string' ||
      !/^tt\d{7,12}$/.test(film) ||
      typeof playing !== 'boolean' ||
      !integer(position) ||
      !integer(duration) ||
      !integer(generation) ||
      !integer(sample)
    )
      return reject(peer)
    tv.state = {
      type: 'state',
      film,
      playing,
      position,
      duration,
      generation,
      sample,
    }
    tv.reported = Date.now()
  } else if (m.type === 'idle') tv.state = undefined
  else return reject(peer)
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

async function command(c: Controller, m: Frame) {
  const { peer, tv } = c
  if (!c.approved) return reject(peer)
  if (!c.nonce || m.nonce !== c.nonce) return
  const basis = tv.state
  c.nonce = undefined
  if (!(await device(tv.peer, tv.household, tv.attendees, true)))
    return reject(tv.peer)
  if (
    !(await current(c)) ||
    !tv.state ||
    tv.state !== basis ||
    Date.now() - tv.reported > 10_000 ||
    c.nonce
  )
    return
  const { generation, sample } = tv.state
  const { type, position } = m
  if (
    type !== 'play' &&
    type !== 'pause' &&
    !(
      type === 'seek' &&
      integer(position) &&
      position <= Number(tv.state.duration)
    )
  )
    return reject(peer)
  c.active = Date.now()
  send(tv.peer, {
    type,
    generation,
    sample,
    ...(type === 'seek' ? { position } : {}),
  })
}

async function receive(peer: Peer, m: Frame) {
  const tv = hosts.get(peer.id)
  if (tv) return receiveTv(tv, m)
  const c = controls.get(peer.id)
  if (c) return command(c, m)
  const { household, attendees, person } = m
  if (typeof household !== 'string' || !/^[a-z0-9-]+$/.test(household))
    return reject(peer)
  if (
    m.type === 'host' &&
    Array.isArray(attendees) &&
    attendees.every((p) => typeof p === 'string')
  ) {
    const id = await device(peer, household, attendees, true)
    if (!id) return reject(peer)
    for (const old of hosts.values()) if (old.id === id) reject(old.peer)
    hosts.set(peer.id, {
      peer,
      household,
      attendees,
      id,
      reported: 0,
      controllers: new Map(),
    })
    send(peer, { type: 'hosting', id })
    return
  }
  if (typeof person !== 'string') return reject(peer)
  const label = await member(peer, household, person)
  if (!label) return reject(peer)
  const available = [...hosts.values()].filter((h) => h.household === household)
  if (m.type === 'list') {
    send(peer, { type: 'list', ids: available.map((h) => h.id) })
    return
  }
  const target = available.find((h) => h.id === m.id)
  if (m.type !== 'request' || !target || target.controllers.size >= 12)
    return reject(peer)
  if (
    !(await device(target.peer, household, target.attendees, true)) ||
    !hosts.has(target.peer.id)
  )
    return reject(peer)
  const controller = {
    peer,
    tv: target,
    person,
    approved: false,
    active: Date.now(),
  }
  target.controllers.set(peer.id, controller)
  controls.set(peer.id, controller)
  send(peer, { type: 'waiting', controller: peer.id })
  send(target.peer, { type: 'request', controller: peer.id, label })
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
