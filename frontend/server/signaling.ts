// The Finder's own WebTorrent tracker (#2574): browsers that play the same
// torrent find each other here and trade WebRTC offers and answers, and
// nothing else. A byte of the file never passes through it, it names no
// relay (the pages use STUN only, `browser-torrent.ts`), and it keeps no
// address, title or account: a swarm is an infoHash and the sockets in it.
//
// A socket joins with a grant (`?acesso=`), which the resolver gives only
// with a torrent it chose for that Casa and profile (`households.ts`): the
// grant names that one infoHash, comes from a page of this site and lives
// while it is in use, never more than GRANT_MAX.
import { randomBytes } from 'node:crypto'

/** A WebSocket as Nitro gives it (`defineWebSocketHandler`). */
export type SignalPeer = {
  id: string
  request: Request
  send(data: string): unknown
  close(code?: number, reason?: string): void
}

/** How long a grant waits for its first socket, and for the next one after
 * the last closed (a page that lost its network comes back). */
export const GRANT_WAIT = 10 * 60_000
/** A grant's whole life, in use or not. */
export const GRANT_MAX = 6 * 60 * 60_000
/** A socket that announced nothing for this long is closed: a page
 * announces every INTERVAL seconds while it plays. */
export const IDLE = 5 * 60_000
/** The announce interval the pages are told, in seconds. */
const INTERVAL = 120
/** Peers in a swarm, offers one announce passes on, and the size of one
 * message: SDP with its candidates, never media. */
const SWARM_MAX = 50
const OFFERS_MAX = 10
const MESSAGE_MAX = 64 * 1024
const SDP_MAX = 16 * 1024
/** Messages one socket may send per minute. */
const RATE = 60
const GRANTS_MAX = 10_000

/** WebSocket close code for a socket refused or dropped by policy. */
const POLICY = 1008

type Grant = { infoHash: string; until: number; end: number; open: number }
type Member = {
  peer: SignalPeer
  grant: Grant
  /** The torrent's peer id, binary, once it announced. */
  peerId?: string
  seeding: boolean
  seen: number
  window: number
  count: number
}
type Frame = Record<string, unknown>

const binary = (value: unknown): value is string =>
  typeof value === 'string' && value.length === 20
const hex = (value: string) => Buffer.from(value, 'latin1').toString('hex')
const description = (value: unknown, type: string) =>
  typeof value === 'object' &&
  value !== null &&
  (value as Frame).type === type &&
  typeof (value as Frame).sdp === 'string' &&
  ((value as Frame).sdp as string).length <= SDP_MAX

/** Grants, swarms and sockets of one server process; a restart forgets
 * them, and the pages announce again with a new grant on the next play. */
export function signaling(now: () => number = Date.now) {
  const grants = new Map<string, Grant>()
  const members = new Map<string, Member>()
  const swarms = new Map<string, Map<string, Member>>()

  function live(grant: Grant) {
    const at = now()
    return at < grant.end && (grant.open > 0 || at < grant.until)
  }
  function forget() {
    for (const [id, grant] of grants) if (!live(grant)) grants.delete(id)
  }
  function drop(member: Member) {
    if (!members.delete(member.peer.id)) return
    member.grant.open--
    member.grant.until = now() + GRANT_WAIT
    const swarm = swarms.get(member.grant.infoHash)
    if (member.peerId && swarm?.get(member.peerId) === member)
      swarm.delete(member.peerId)
    if (swarm?.size === 0) swarms.delete(member.grant.infoHash)
  }
  function refuse(peer: SignalPeer) {
    const member = members.get(peer.id)
    if (member) drop(member)
    peer.close(POLICY)
  }
  const send = (member: Member, frame: Frame) =>
    member.peer.send(JSON.stringify(frame))

  /** A grant for the torrent `infoHash` (hex), for the page the resolver
   * just gave it to. */
  function grant(infoHash: string) {
    forget()
    while (grants.size >= GRANTS_MAX) {
      const oldest = grants.keys().next().value
      if (oldest === undefined) break
      grants.delete(oldest)
    }
    const id = randomBytes(24).toString('base64url')
    const at = now()
    grants.set(id, {
      infoHash: infoHash.toLowerCase(),
      until: at + GRANT_WAIT,
      end: at + GRANT_MAX,
      open: 0,
    })
    return id
  }

  /** Pages in the swarm of `infoHash` (hex) now. */
  const peers = (infoHash: string) =>
    swarms.get(infoHash.toLowerCase())?.size ?? 0

  function open(peer: SignalPeer) {
    const url = URL.parse(peer.request.url)
    const id = url?.searchParams.get('acesso') ?? ''
    const grant = grants.get(id)
    if (!grant || !live(grant) || !sameSite(peer.request))
      return peer.close(POLICY)
    grant.open++
    members.set(peer.id, {
      peer,
      grant,
      seeding: false,
      seen: now(),
      window: now(),
      count: 0,
    })
  }

  function message(peer: SignalPeer, raw: string) {
    const member = members.get(peer.id)
    if (!member) return peer.close(POLICY)
    if (raw.length > MESSAGE_MAX || !paced(member)) return refuse(peer)
    let frame: Frame
    try {
      frame = JSON.parse(raw) as Frame
    } catch {
      return refuse(peer)
    }
    if (!accepted(member, frame)) return refuse(peer)
    member.seen = now()
    if (frame.action === 'scrape') return scrape(member)
    announce(member, frame)
  }
  function paced(member: Member) {
    const at = now()
    if (at - member.window >= 60_000) {
      member.window = at
      member.count = 0
    }
    return ++member.count <= RATE
  }
  /** `infoHash` (binary) names the torrent of this socket's grant. */
  const ours = (member: Member, infoHash: unknown) =>
    binary(infoHash) && hex(infoHash) === member.grant.infoHash
  /** Only this socket's torrent, and one peer id for it. */
  function accepted(member: Member, frame: Frame) {
    if (frame.action === 'scrape')
      return frame.info_hash === undefined || ours(member, frame.info_hash)
    return (
      frame.action === 'announce' &&
      ours(member, frame.info_hash) &&
      binary(frame.peer_id) &&
      (member.peerId === undefined || member.peerId === frame.peer_id)
    )
  }
  function counts(swarm: Map<string, Member> | undefined) {
    let complete = 0
    for (const m of swarm?.values() ?? []) if (m.seeding) complete++
    return { complete, incomplete: (swarm?.size ?? 0) - complete }
  }
  function scrape(member: Member) {
    const { infoHash } = member.grant
    const key = Buffer.from(infoHash, 'hex').toString('latin1')
    send(member, {
      action: 'scrape',
      files: { [key]: { ...counts(swarms.get(infoHash)), downloaded: 0 } },
    })
  }
  function announce(member: Member, frame: Frame) {
    const { infoHash } = member.grant
    const peerId = frame.peer_id as string
    if (frame.answer !== undefined) return answer(member, frame)
    const swarm = swarms.get(infoHash) ?? new Map<string, Member>()
    if (frame.event === 'stopped') {
      if (swarm.get(peerId) === member) swarm.delete(peerId)
      if (!swarm.size) swarms.delete(infoHash)
      return
    }
    if (!swarm.has(peerId) && swarm.size >= SWARM_MAX)
      return refuse(member.peer)
    member.peerId = peerId
    member.seeding = frame.left === 0 || frame.event === 'completed'
    swarm.set(peerId, member)
    swarms.set(infoHash, swarm)
    send(member, {
      action: 'announce',
      info_hash: frame.info_hash,
      interval: INTERVAL,
      ...counts(swarm),
    })
    offer(member, swarm, frame)
  }
  /** Each offer to one other page of the swarm, at random. */
  function offer(member: Member, swarm: Map<string, Member>, frame: Frame) {
    if (!Array.isArray(frame.offers)) return
    const others = [...swarm.values()].filter((m) => m !== member)
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[others[i], others[j]] = [others[j] as Member, others[i] as Member]
    }
    const offers = frame.offers.slice(0, OFFERS_MAX)
    for (const [index, item] of offers.entries()) {
      const to = others[index]
      if (!to) return
      const { offer, offer_id } = (item ?? {}) as Frame
      if (!description(offer, 'offer') || !binary(offer_id)) continue
      send(to, {
        action: 'announce',
        info_hash: frame.info_hash,
        peer_id: member.peerId,
        offer_id,
        offer,
      })
    }
  }
  function answer(member: Member, frame: Frame) {
    const swarm = swarms.get(member.grant.infoHash)
    const to = binary(frame.to_peer_id)
      ? swarm?.get(frame.to_peer_id)
      : undefined
    if (
      !to ||
      member.peerId !== frame.peer_id ||
      !description(frame.answer, 'answer') ||
      !binary(frame.offer_id)
    )
      return
    send(to, {
      action: 'announce',
      info_hash: frame.info_hash,
      peer_id: member.peerId,
      offer_id: frame.offer_id,
      answer: frame.answer,
    })
  }

  function close(peer: SignalPeer) {
    const member = members.get(peer.id)
    if (member) drop(member)
  }

  /** Closes the sockets that went quiet or outlived their grant, and
   * forgets the grants nobody uses: run every minute. */
  function sweep() {
    const at = now()
    // A Map may lose entries while it is iterated.
    for (const member of members.values())
      if (at - member.seen >= IDLE || at >= member.grant.end)
        refuse(member.peer)
    forget()
  }

  return { grant, peers, open, message, close, sweep }
}

/** A socket opened by a page of this site: its Origin is the host it
 * asked. Another site's page, or no page, is refused. */
function sameSite(request: Request) {
  const origin = URL.parse(request.headers.get('origin') ?? '')
  const host = request.headers.get('host')
  return Boolean(origin && host && origin.host === host)
}

const KEY = Symbol.for('finder.signaling')
/** The process's one tracker, shared by the resolver, which grants, and the
 * WebSocket handler, whichever bundle each one is in. */
export function processSignaling(): ReturnType<typeof signaling> {
  const global = globalThis as { [KEY]?: ReturnType<typeof signaling> }
  if (!global[KEY]) {
    const tracker = signaling()
    global[KEY] = tracker
    setInterval(tracker.sweep, 60_000).unref()
  }
  return global[KEY]
}
