// A torrent played in this browser (#2573): WebRTC peers found through the
// secure WebSocket trackers the server validated and the Finder's own
// tracker, which only passes offers and answers between pages that were
// given the torrent (#2574), and the HTTPS web seeds; never a native
// tracker or the DHT. Peers connect directly, with STUN and never a relay:
// no byte of the file passes through the Finder's server. The <video> reads
// the file through the service worker (`/webtorrent/`), and the peers and
// what this browser shares last only while the play does.
import { TorrentUnavailable } from './local-service'

/** A torrent as the resolver gives it to a browser that asked for
 * `webTorrents`. */
export type BrowserTorrent = {
  infoHash: string
  fileIdx?: number
  webTrackers: string[]
  webSeeds?: string[]
  /** The grant that admits this page to the Finder's tracker for this
   * torrent (#2574). */
  signal?: string
}

/** STUN only: it tells a page its public address, so two pages on distinct
 * networks reach each other. Never a TURN server, which would relay the
 * file (#2574). */
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }] }

/** The Finder's tracker on this site, for the grant `signal`. */
function finderTracker(signal: string) {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return (
    scheme +
    '//' +
    location.host +
    '/api/tv/sinal?acesso=' +
    encodeURIComponent(signal)
  )
}

/** How long a torrent may take to reach a peer and read what it holds. */
const BROWSER_TORRENT_WAIT_MS = 20_000
/** How long a peer that gave the file list may send none of the video
 * (#2738): it may never send any. */
const SILENT_MS = 12_000

/** Whether this browser can play a torrent: WebRTC, which a browser or its
 * settings may turn off, and a service worker in charge of the page. */
export function browserTorrents() {
  return (
    typeof RTCPeerConnection === 'function' &&
    Boolean(navigator.serviceWorker?.controller)
  )
}

function magnet({
  infoHash,
  webTrackers,
  webSeeds = [],
  signal,
}: BrowserTorrent) {
  const trackers = signal
    ? [finderTracker(signal), ...webTrackers]
    : webTrackers
  return (
    'magnet:?xt=urn:btih:' +
    infoHash +
    trackers.map((t) => '&tr=' + encodeURIComponent(t)).join('') +
    webSeeds.map((s) => '&ws=' + encodeURIComponent(s)).join('')
  )
}

type Client = InstanceType<
  typeof import('webtorrent/dist/webtorrent.min.js').default
>
/** The page's one WebTorrent client and the server the service worker asks,
 * while a torrent is open: two would both answer the worker's requests. */
let shared: Promise<{ client: Client; close: () => void }> | undefined
let open = 0
async function start() {
  const [{ default: WebTorrent }, registration] = await Promise.all([
    import('webtorrent/dist/webtorrent.min.js'),
    navigator.serviceWorker.ready,
  ])
  const client = new WebTorrent({
    dht: false,
    lsd: false,
    utp: false,
    natUpnp: false,
    natPmp: false,
    tracker: { rtcConfig: ICE },
  })
  const server = client.createServer({ controller: registration })
  return {
    client,
    close() {
      server.close()
      client.destroy()
    },
  }
}

/** Until `torrent` tells `event`, or fails; TorrentUnavailable after `wait`. */
function told(
  torrent: ReturnType<Client['add']>,
  event: 'ready' | 'download',
  signal: AbortSignal,
  wait: number,
) {
  return new Promise<void>((done, fail) => {
    const timer = setTimeout(
      () => finish(new TorrentUnavailable('no_peers')),
      wait,
    )
    const stop = () => finish(signal.reason)
    const failed = () => finish(new TorrentUnavailable('torrent'))
    const heard = () => finish()
    signal.addEventListener('abort', stop, { once: true })
    function finish(error?: unknown) {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      torrent.off(event, heard)
      if (error === undefined) done()
      else fail(error)
    }
    torrent.once(event, heard)
    torrent.once('error', failed)
  })
}

/** What this browser saw of a torrent (#2575): the peers it holds and the
 * bytes a second it gets from them. */
export type TorrentObservation = { peers: number; throughput: number }

/** The file of `source` this browser plays, once the first bytes of it
 * arrived: its address for the <video>; `seen`, what it gets from its
 * peers now (as it was at the close, once closed); and `close`, which stops
 * its peers, what this browser shares of it and its store, and the client
 * with the last one. A torrent nobody reaches within `wait` fails with
 * TorrentUnavailable; `signal` stops it all. `reached` hears of its first peer
 * and its first bytes (#3236). */
export async function openBrowserTorrent(
  source: BrowserTorrent,
  signal: AbortSignal,
  reached?: (what: 'firstPeer' | 'firstBytes') => void,
  wait = BROWSER_TORRENT_WAIT_MS,
) {
  signal.throwIfAborted()
  open++
  shared ??= start()
  const session = shared
  let torrent: ReturnType<Client['add']> | undefined
  let closed = false
  let last: TorrentObservation = { peers: 0, throughput: 0 }
  function seen() {
    if (!closed && torrent)
      last = {
        peers: torrent.numPeers,
        throughput: Math.round(torrent.downloadSpeed),
      }
    return last
  }
  function close() {
    if (closed) return
    seen()
    closed = true
    torrent?.destroy({ destroyStore: true })
    if (--open > 0) return
    if (shared === session) shared = undefined
    void session.then(({ close }) => close()).catch(() => undefined)
  }
  try {
    const { client } = await session
    signal.throwIfAborted()
    // The same torrent again (a retry) replaces the one still open.
    const replaced = await client.get(source.infoHash)
    if (replaced)
      await new Promise((done) =>
        replaced.destroy({ destroyStore: true }, done),
      )
    torrent = client.add(magnet(source), { destroyStoreOnDestroy: true })
    torrent.once('wire', () => reached?.('firstPeer'))
    await told(torrent, 'ready', signal, wait)
    const file = torrent.files[source.fileIdx ?? 0]
    if (!file) throw new TorrentUnavailable('no_file')
    for (const other of torrent.files) if (other !== file) other.deselect()
    if (!torrent.downloaded && !file.done)
      await told(torrent, 'download', signal, SILENT_MS)
    reached?.('firstBytes')
    return { url: file.streamURL, seen, close }
  } catch (error) {
    close()
    throw error
  }
}
