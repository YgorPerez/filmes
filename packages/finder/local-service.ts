/** The local torrent engine a browser plays through (#1938): the Motor do
 * filmes on this PC (packages/pc-service), or else the Stremio service. The
 * site finds it the way web.stremio.com finds Stremio's server, by asking the
 * loopback; Chrome asks the person first (Local Network Access).
 *
 * The bytes go from the engine on this computer to the player: never through
 * the VPS. */

/** The Motor do filmes, which answers only this site's origin. */
export const MOTOR_PORT = 11471
/** Stremio's own service, the fallback (its API is the same). */
const STREMIO_PORT = 11470
/** The release whose installers the site offers (`motor-v*` tags,
 * .github/workflows/pc-service.yml). */
export const MOTOR_RELEASE = 'motor-v0.1.0'

export type LocalService = {
  /** Its base URL, ending in `/`. */
  base: string
  kind: 'motor' | 'stremio'
}

type Fetch = typeof fetch

/** Until the person answers Chrome's question, the request waits; nothing
 * listening fails at once. */
const PROBE_TIMEOUT = 30_000

async function answers(
  fetcher: Fetch,
  url: string,
  check: (body: unknown) => boolean,
) {
  try {
    const response = await fetcher(url, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT),
      cache: 'no-store',
    })
    return response.ok && check(await response.json())
  } catch {
    return false
  }
}

/** The local service running on this computer, or null. */
export async function findLocalService(
  fetcher: Fetch = fetch,
): Promise<LocalService | null> {
  const motor = `http://127.0.0.1:${MOTOR_PORT}/`
  if (
    await answers(fetcher, motor + 'filmes', (body) => {
      const status = body as { service?: string; ready?: boolean } | null
      return status?.service === 'filmes-motor' && status.ready === true
    })
  )
    return { base: motor, kind: 'motor' }
  const stremio = `http://127.0.0.1:${STREMIO_PORT}/`
  if (
    await answers(
      fetcher,
      stremio + 'settings',
      (body) => typeof body === 'object' && body !== null,
    )
  )
    return { base: stremio, kind: 'stremio' }
  return null
}

/** The torrent the server chose for a Casa without Real-Debrid. */
export type LocalTorrent = {
  infoHash: string
  fileIdx: number | null
  trackers: string[]
}

/** What the engine plays: a torrent, or an HTTPS file it relays (the seam a
 * Real-Debrid link goes through, to remux it or read its bytes: #1940, #1942,
 * #1945, #1947, #1948). */
export type LocalSource = { torrent: LocalTorrent } | { url: string }

/** The torrent in the engine was not playable: another may be. */
export class TorrentUnavailable extends Error {}

/** Opens the source in the engine and gives the URL the player reads. A
 * torrent is created first, with the trackers that spare the DHT wait. */
export async function openLocal(
  service: LocalService,
  source: LocalSource,
  fetcher: Fetch = fetch,
): Promise<string> {
  if ('url' in source) {
    if (service.kind !== 'motor') throw new TorrentUnavailable('relay')
    return service.base + 'proxy/stream?d=' + encodeURIComponent(source.url)
  }
  const { infoHash, fileIdx, trackers } = source.torrent
  const hash = infoHash.toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(hash)) throw new TorrentUnavailable('hash')
  const response = await fetcher(service.base + hash + '/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      torrent: { infoHash: hash },
      peerSearch: {
        sources: [...trackers.map((t) => 'tracker:' + t), 'dht:' + hash],
        min: 40,
        max: 150,
      },
      guessFileIdx: fileIdx === null,
    }),
  }).catch(() => {
    throw new TorrentUnavailable('create')
  })
  if (!response.ok) throw new TorrentUnavailable('create ' + response.status)
  const stats = (await response.json()) as {
    files?: unknown[]
    guessedFileIdx?: number
  }
  const file = fileIdx ?? stats.guessedFileIdx ?? -1
  if (!(file >= 0 && file < (stats.files?.length ?? 0)))
    throw new TorrentUnavailable('no file ' + file)
  return service.base + hash + '/' + file
}

/** Drops the torrent: nothing keeps seeding once playback closes. (A closed
 * tab cannot ask; the Motor drops it a minute after its last reader.) */
export function closeLocal(
  service: LocalService,
  source: LocalSource,
  fetcher: Fetch = fetch,
) {
  if (!('torrent' in source)) return
  const hash = source.torrent.infoHash.toLowerCase()
  void fetcher(service.base + hash + '/remove', { keepalive: true }).catch(
    () => undefined,
  )
}

export type Installer = { label: string; href: string }

const download = (file: string) =>
  `https://github.com/YgorPerez/filmes/releases/download/${MOTOR_RELEASE}/${file}`

/** The installers for this computer, its own first. No macOS installer
 * (map #1932); a phone or TV plays torrents in the app instead. */
export function motorInstallers(agent = navigator.userAgent): Installer[] {
  const windows = {
    label: 'Baixar para Windows',
    href: download('filmes-motor-windows-amd64.msi'),
  }
  const linux = [
    {
      label: 'Baixar para Linux',
      href: download('filmes-motor-linux-amd64.tar.gz'),
    },
    {
      label: 'Linux ARM',
      href: download('filmes-motor-linux-arm64.tar.gz'),
    },
  ]
  if (/Android|iPhone|iPad|CrOS|Macintosh|Mac OS X/i.test(agent)) return []
  if (/Windows/i.test(agent)) return [windows]
  if (/Linux|X11/i.test(agent)) return linux
  return [windows, ...linux]
}
