// A torrent played in this browser (#2573): WebRTC peers found through the
// secure WebSocket trackers the server validated, and the HTTPS web seeds;
// never a native tracker, the DHT or the Finder's server. The <video> reads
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
}

/** How long a torrent may take to reach a peer and read what it holds. */
const BROWSER_TORRENT_WAIT_MS = 20_000

/** Whether this browser can play a torrent: WebRTC, which a browser or its
 * settings may turn off, and a service worker in charge of the page. */
export function browserTorrents() {
  return (
    typeof RTCPeerConnection === 'function' &&
    Boolean(navigator.serviceWorker?.controller)
  )
}

function magnet({ infoHash, webTrackers, webSeeds = [] }: BrowserTorrent) {
  return (
    'magnet:?xt=urn:btih:' +
    infoHash +
    webTrackers.map((t) => '&tr=' + encodeURIComponent(t)).join('') +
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

/** Until `torrent` is ready, a peer having given its metadata, or fails;
 * TorrentUnavailable after `wait`. */
function ready(
  torrent: ReturnType<Client['add']>,
  signal: AbortSignal,
  wait: number,
) {
  return new Promise<void>((done, fail) => {
    const timer = setTimeout(
      () => finish(new TorrentUnavailable('no_peers')),
      wait,
    )
    const stop = () => finish(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    function finish(error?: unknown) {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      if (error === undefined) done()
      else fail(error)
    }
    torrent.once('ready', () => finish())
    torrent.once('error', () => finish(new TorrentUnavailable('torrent')))
  })
}

/** The file of `source` this browser plays, once a peer gave the torrent's
 * metadata: its address for the <video>, and `close`, which stops its
 * peers, what this browser shares of it and its store, and the client with
 * the last one. A torrent nobody reaches within `wait` fails with
 * TorrentUnavailable; `signal` stops it all. */
export async function openBrowserTorrent(
  source: BrowserTorrent,
  signal: AbortSignal,
  wait = BROWSER_TORRENT_WAIT_MS,
) {
  signal.throwIfAborted()
  open++
  shared ??= start()
  const session = shared
  let torrent: ReturnType<Client['add']> | undefined
  let closed = false
  function close() {
    if (closed) return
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
    await ready(torrent, signal, wait)
    const file = torrent.files[source.fileIdx ?? 0]
    if (!file) throw new TorrentUnavailable('no_file')
    for (const other of torrent.files) if (other !== file) other.deselect()
    return { url: file.streamURL, close }
  } catch (error) {
    close()
    throw error
  }
}
