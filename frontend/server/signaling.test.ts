// The Finder's WebTorrent tracker (#2574) through its socket hooks, as Nitro
// calls them: who gets in, what it passes between pages, and what it closes.
import { expect, test } from 'vite-plus/test'
import { GRANT_MAX, GRANT_WAIT, IDLE, signaling } from './signaling'

const HASH = 'ab'.repeat(20)
const OTHER = 'cd'.repeat(20)
const binary = (hex: string) => Buffer.from(hex, 'hex').toString('latin1')
const peerId = (n: number) => String(n).padStart(20, '-')
const offerId = (n: number) => String(n).padStart(20, '*')

function setup() {
  let time = 0
  const tracker = signaling(() => time)
  let ids = 0
  /** A page's socket with `grant`, from `origin` to the site's host. */
  function connect(grant: string, origin = 'https://finder.example') {
    const received: Record<string, unknown>[] = []
    const socket = {
      id: String(++ids),
      closed: undefined as number | undefined,
      request: new Request(
        'https://finder.example/api/tv/sinal?acesso=' + grant,
        { headers: { origin, host: 'finder.example' } },
      ),
      send: (data: string) =>
        received.push(JSON.parse(data) as Record<string, unknown>),
      close(code?: number) {
        if (socket.closed !== undefined) return
        socket.closed = code ?? 1000
        tracker.close(socket)
      },
    }
    tracker.open(socket)
    const say = (frame: object) =>
      tracker.message(socket, JSON.stringify(frame))
    return {
      socket,
      received,
      say,
      announce(peer: number, extra: object = {}, hash = HASH) {
        say({
          action: 'announce',
          info_hash: binary(hash),
          peer_id: peerId(peer),
          left: 100,
          ...extra,
        })
      },
      leave() {
        socket.close()
      },
    }
  }
  return {
    tracker,
    connect,
    advance: (ms: number) => {
      time += ms
    },
  }
}

const offer = (n: number) => ({
  offer_id: offerId(n),
  offer: { type: 'offer', sdp: 'v=0 offer ' + n },
})

test('pages with a grant for the torrent trade offers and answers, and nothing else passes', () => {
  const { tracker, connect } = setup()
  const seeder = connect(tracker.grant(HASH))
  seeder.announce(1, { left: 0 })
  expect(seeder.received).toEqual([
    {
      action: 'announce',
      info_hash: binary(HASH),
      interval: 120,
      complete: 1,
      incomplete: 0,
    },
  ])
  expect(tracker.peers(HASH)).toBe(1)

  const viewer = connect(tracker.grant(HASH))
  viewer.announce(2, { offers: [offer(7), offer(8)] })
  expect(viewer.received.at(-1)).toMatchObject({ complete: 1, incomplete: 1 })
  // One offer per other page: only the seeder is there.
  expect(seeder.received.at(-1)).toEqual({
    action: 'announce',
    info_hash: binary(HASH),
    peer_id: peerId(2),
    offer_id: offerId(7),
    offer: { type: 'offer', sdp: 'v=0 offer 7' },
  })
  seeder.announce(1, {
    to_peer_id: peerId(2),
    offer_id: offerId(7),
    answer: { type: 'answer', sdp: 'v=0 answer' },
  })
  expect(viewer.received.at(-1)).toEqual({
    action: 'announce',
    info_hash: binary(HASH),
    peer_id: peerId(1),
    offer_id: offerId(7),
    answer: { type: 'answer', sdp: 'v=0 answer' },
  })
  const scraped = viewer.received.length
  viewer.say({ action: 'scrape', info_hash: binary(HASH) })
  expect(viewer.received.length).toBe(scraped + 1)
  expect(viewer.received.at(-1)).toEqual({
    action: 'scrape',
    files: {
      [binary(HASH)]: { complete: 1, incomplete: 1, downloaded: 0 },
    },
  })

  // A file's bytes, or anything that is not signaling, close the socket.
  viewer.say({ action: 'piece', data: 'x'.repeat(1000) })
  expect(viewer.socket.closed).toBe(1008)
  expect(tracker.peers(HASH)).toBe(1)
  const big = connect(tracker.grant(HASH))
  tracker.message(big.socket, 'x'.repeat(70 * 1024))
  expect(big.socket.closed).toBe(1008)
})

test('a socket gets in only with a live grant from a page of this site, and only for its torrent', () => {
  const { tracker, connect, advance } = setup()
  expect(connect('made-up').socket.closed).toBe(1008)
  expect(
    connect(tracker.grant(HASH), 'https://other.example').socket.closed,
  ).toBe(1008)
  const stale = tracker.grant(HASH)
  advance(GRANT_WAIT)
  expect(connect(stale).socket.closed).toBe(1008)

  const page = connect(tracker.grant(HASH))
  expect(page.socket.closed).toBeUndefined()
  page.announce(1, {}, OTHER)
  expect(page.socket.closed).toBe(1008)
  expect(tracker.peers(OTHER)).toBe(0)
})

test('an answer goes only to a page in the same swarm, and an offer to nobody when the page is alone', () => {
  const { tracker, connect } = setup()
  const alone = connect(tracker.grant(HASH))
  alone.announce(1, { offers: [offer(1)] })
  expect(alone.received).toHaveLength(1)
  const elsewhere = connect(tracker.grant(OTHER))
  elsewhere.announce(2, {}, OTHER)
  alone.announce(1, {
    to_peer_id: peerId(2),
    offer_id: offerId(1),
    answer: { type: 'answer', sdp: 'v=0' },
  })
  expect(elsewhere.received).toHaveLength(1)
  // A page cannot speak for another peer id.
  alone.announce(3)
  expect(alone.socket.closed).toBe(1008)
})

test('leaving, stopping or going quiet takes a page out of the swarm, and a grant ends while unused or at its limit', () => {
  const { tracker, connect, advance } = setup()
  const grant = tracker.grant(HASH)
  const first = connect(grant)
  first.announce(1)
  const second = connect(tracker.grant(HASH))
  second.announce(2)
  expect(tracker.peers(HASH)).toBe(2)

  // Stopped: out of the swarm, the socket still open for the next torrent.
  second.announce(2, { event: 'stopped' })
  expect(tracker.peers(HASH)).toBe(1)
  expect(second.socket.closed).toBeUndefined()

  // Cancelled, or the page left: its socket closed.
  first.leave()
  expect(tracker.peers(HASH)).toBe(0)
  // The same page comes back with its grant while it is fresh…
  advance(GRANT_WAIT - 1)
  const back = connect(grant)
  expect(back.socket.closed).toBeUndefined()
  back.announce(1)

  // …and a socket that announced nothing for IDLE is closed.
  advance(IDLE - 1)
  second.announce(2)
  tracker.sweep()
  expect(back.socket.closed).toBeUndefined()
  advance(1)
  tracker.sweep()
  expect(back.socket.closed).toBe(1008)
  expect(second.socket.closed).toBeUndefined()

  // In use or not, no grant outlives GRANT_MAX.
  advance(GRANT_MAX)
  second.announce(2)
  tracker.sweep()
  expect(second.socket.closed).toBe(1008)
  expect(tracker.peers(HASH)).toBe(0)
})

test('a page that floods the tracker is closed', () => {
  const { tracker, connect } = setup()
  const page = connect(tracker.grant(HASH))
  for (let i = 0; i < 61; i++) page.announce(1)
  expect(page.socket.closed).toBe(1008)
  expect(tracker.peers(HASH)).toBe(0)
})
