// Asks UDP trackers how many people share torrents now (BEP 15): a connect,
// then a scrape of up to 70 infoHashes a packet. The trackers' hosts come
// from addons, so a name only counts when every address it has is public, and
// the packet goes to the address that was checked, never to the name.
import { randomInt } from 'node:crypto'
import { createSocket } from 'node:dgram'
import { Resolver } from 'node:dns/promises'
import { BlockList, isIPv4 } from 'node:net'

export type Socket = {
  send: (packet: Buffer, port: number, address: string) => void
  close: () => void
}
/** What reaches the network, which a test replaces. */
export type Transport = {
  /** The IPv4 addresses of a name. */
  resolve: (host: string) => Promise<string[]>
  open: (
    heard: (packet: Buffer, port: number, address: string) => void,
  ) => Socket
}

export const udp: Transport = {
  resolve: (host) => new Resolver({ timeout: 1000, tries: 1 }).resolve4(host),
  open(heard) {
    const socket = createSocket('udp4')
    // A closed UDP only means that no count arrives.
    socket.on('error', () => {})
    socket.on('message', (packet, { port, address }) =>
      heard(packet, port, address),
    )
    return {
      send: (packet, port, address) =>
        socket.send(packet, port, address, () => {}),
      close: () => socket.close(),
    }
  },
}

const special = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  special.addSubnet(network, prefix)

const publicAddress = (address: string) =>
  isIPv4(address) && !special.check(address)

/** The host and port of a `udp://` tracker that names both. */
export function udpHost(tracker: string) {
  const url = URL.parse(tracker)
  return url?.protocol === 'udp:' && url.hostname && Number(url.port) > 0
    ? url.host
    : undefined
}

const PROTOCOL = 0x41727101980n
const CONNECT = 0
const SCRAPE = 2
const PACKET_HASHES = 70
/** More than any swarm has: a tracker that says so is not counting. */
const ABSURD = 1_000_000

function request(connection: bigint, action: number, transaction: number) {
  const packet = Buffer.alloc(16)
  packet.writeBigUInt64BE(connection, 0)
  packet.writeUInt32BE(action, 8)
  packet.writeUInt32BE(transaction, 12)
  return packet
}

type Asked = {
  action: number
  address: string
  port: number
  hashes: readonly string[]
}

/** The first 8 bytes of an answer: what it answers, and to which packet. */
const headOf = (packet: Buffer) =>
  packet.length < 8
    ? undefined
    : { action: packet.readUInt32BE(0), transaction: packet.readUInt32BE(4) }

/** The scrapes that follow a connect, one per packet of torrents. */
const scrapesOf = (asked: Asked): Asked[] =>
  Array.from(
    { length: Math.ceil(asked.hashes.length / PACKET_HASHES) },
    (_, i) => ({
      ...asked,
      action: SCRAPE,
      hashes: asked.hashes.slice(i * PACKET_HASHES, (i + 1) * PACKET_HASHES),
    }),
  )

/** Each torrent's seeders in a scrape's answer, which may be cut short. */
const countsIn = (packet: Buffer, { hashes }: Asked) =>
  hashes
    .slice(0, Math.floor((packet.length - 8) / 12))
    .map((hash, i) => ({ hash, seeds: packet.readUInt32BE(8 + i * 12) }))
    .filter(({ seeds }) => seeds < ABSURD)

/** Asks each `host:port` of `asks` for its infoHashes, and says each count as
 * it arrives. A tracker that fails says nothing. The answer ends the scrape. */
export function scrapeTrackers(
  asks: ReadonlyMap<string, readonly string[]>,
  counted: (hash: string, seeds: number) => void,
  { resolve, open }: Transport,
) {
  const waiting = new Map<number, Asked>()
  let closed = false

  /** What the packet answers, when the tracker that was asked sent it. */
  function answered(packet: Buffer, port: number, address: string) {
    const head = headOf(packet)
    const asked = head && waiting.get(head.transaction)
    if (!asked || asked.address !== address || asked.port !== port) return
    waiting.delete(head.transaction)
    return head.action === asked.action ? asked : undefined
  }
  const socket = open((packet, port, address) => {
    const asked = answered(packet, port, address)
    if (asked?.action === SCRAPE)
      for (const { hash, seeds } of countsIn(packet, asked))
        counted(hash, seeds)
    else if (asked && packet.length >= 16)
      for (const scrape of scrapesOf(asked))
        send(packet.readBigUInt64BE(8), scrape)
  })
  function send(connection: bigint, asked: Asked) {
    if (closed) return
    const transaction = randomInt(2 ** 32)
    waiting.set(transaction, asked)
    const head = request(connection, asked.action, transaction)
    const body =
      asked.action === SCRAPE ? Buffer.from(asked.hashes.join(''), 'hex') : []
    socket.send(
      Buffer.concat([head, Buffer.from(body)]),
      asked.port,
      asked.address,
    )
  }
  async function connect(tracker: string, hashes: readonly string[]) {
    const { hostname, port } = new URL('udp://' + tracker)
    const addresses = isIPv4(hostname) ? [hostname] : await resolve(hostname)
    if (!addresses.length || !addresses.every(publicAddress)) return
    send(PROTOCOL, {
      action: CONNECT,
      address: addresses[0]!,
      port: Number(port),
      hashes,
    })
  }
  for (const [tracker, hashes] of asks) connect(tracker, hashes).catch(() => {})
  return () => {
    closed = true
    socket.close()
  }
}
