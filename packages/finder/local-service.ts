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
export const MOTOR_RELEASE = 'motor-v0.3.0'

export type LocalService = {
  /** Its base URL, ending in `/`. */
  base: string
  kind: 'motor' | 'stremio'
  /** It has ffmpeg, so it remuxes any file to HLS for the browser (#1940). */
  remux: boolean
  matroska?: true
  episodes?: true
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
  return (await findMotor(fetcher)) ?? findStremio(fetcher)
}

async function findMotor(fetcher: Fetch): Promise<LocalService | null> {
  const motor = `http://127.0.0.1:${MOTOR_PORT}/`
  let remux = false
  let matroska = false
  let episodes = false
  if (
    await answers(fetcher, motor + 'filmes', (body) => {
      const status = body as {
        service?: string
        ready?: boolean
        remux?: boolean
        matroska?: boolean
        episodes?: boolean
      } | null
      remux = status?.remux === true
      matroska = status?.matroska === true
      episodes = status?.episodes === true
      return status?.service === 'filmes-motor' && status.ready === true
    })
  )
    return {
      base: motor,
      kind: 'motor',
      remux,
      ...(matroska ? { matroska: true as const } : {}),
      ...(episodes ? { episodes: true as const } : {}),
    }
  return null
}

async function findStremio(fetcher: Fetch): Promise<LocalService | null> {
  const stremio = `http://127.0.0.1:${STREMIO_PORT}/`
  if (
    await answers(
      fetcher,
      stremio + 'settings',
      (body) => typeof body === 'object' && body !== null,
    )
  )
    // Stremio's service ships its own ffmpeg.
    return { base: stremio, kind: 'stremio', remux: true }
  return null
}

/** Only a Motor with the range packager can prove the common edit.
 * Never accept child addresses from a resolver or reuse a prior grant. */
export async function openEpisode(
  service: LocalService,
  ask: {
    url: string
    episode: string
    language: string
    session: string
    ceiling: number
  },
  signal: AbortSignal,
  refused: (reason: string, status?: number) => void,
  fetcher: Fetch = fetch,
) {
  if (
    service.kind !== 'motor' ||
    !service.episodes ||
    !service.remux ||
    !ask.url.startsWith('https://') ||
    ask.ceiling < 720
  )
    return
  const endpoint = service.base + 'filmes/episodes'
  try {
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(ask),
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      cache: 'no-store',
    })
    if (!response.ok) {
      refused('refused', response.status)
      return
    }
    const proof = (await response.json()) as {
      manifest: string
      variants: unknown
      audio: string
      subtitles: string
      id: string
      session: string
      episode: string
      language: string
      timeline: string
      edits: string
      duration: number
      height: number
      track: number
    }
    if (
      !proof ||
      typeof proof.id !== 'string' ||
      !/^[A-Z2-7]{26}$/.test(proof.id) ||
      proof.session !== ask.session ||
      proof.episode !== ask.episode ||
      proof.language !== ask.language
    ) {
      refused('episode_session')
      return
    }
    const root = endpoint + '/' + proof.id + '/'
    async function close() {
      try {
        const result = await fetcher(root, {
          method: 'DELETE',
          keepalive: true,
        })
        if (!result.ok) refused('episode_close', result.status)
      } catch {
        refused('episode_close_network')
      }
    }
    if (
      signal.aborted ||
      typeof proof.manifest !== 'string' ||
      !proof.manifest.startsWith('#EXTM3U\n') ||
      !Array.isArray(proof.variants) ||
      proof.variants.length !== 2 ||
      proof.variants[0] !== 'low' ||
      proof.variants[1] !== 'high' ||
      proof.audio !== 'audio' ||
      proof.subtitles !== 'external-or-off' ||
      !Number.isFinite(proof.duration) ||
      proof.duration <= 0 ||
      !Number.isInteger(proof.track) ||
      proof.track < 0 ||
      ![720, 1080, 2160].includes(proof.height) ||
      proof.height > ask.ceiling ||
      typeof proof.timeline !== 'string' ||
      !proof.timeline ||
      typeof proof.edits !== 'string' ||
      !proof.edits
    ) {
      void close()
      if (!signal.aborted) refused('episode_proof')
      return
    }
    const episodeRenditions = ['low', 'high'].map((name) => ({
      uri: root + name + '.m3u8',
      episode: ask.episode,
      local: true,
      duration: proof.duration,
      timeline: proof.timeline,
      edits: proof.edits,
      audio: root + proof.audio + '.m3u8',
      subtitles: null,
    }))
    const url = root + 'master.m3u8'
    // A paused or fully buffered element makes no fragment requests.
    // Detaching stops renewal. A lost tab still expires at the Motor.
    const renewal = setInterval(async () => {
      try {
        const response = await fetcher(url, {
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        })
        if (!response.ok) refused('episode_renew', response.status)
        await response.body?.cancel()
      } catch {
        refused('episode_renew_network')
      }
    }, 120000)
    return {
      url,
      manifest: proof.manifest,
      height: proof.height,
      episodeRenditions,
      close() {
        clearInterval(renewal)
        return close()
      },
    }
  } catch {
    if (!signal.aborted) refused('episode_unavailable')
  }
}

/** Start inspection while the page mounts its lazy HLS reader. Never wait
 * for it before starting ordinary playback. Only one attachment may claim it. */
export function prepareEpisode(
  service: LocalService,
  ask: Parameters<typeof openEpisode>[1],
  source: AbortSignal,
  refused: Parameters<typeof openEpisode>[3],
) {
  const work = new AbortController()
  const cancel = () => work.abort()
  const deadline = setTimeout(cancel, 4000)
  source.addEventListener('abort', cancel, { once: true })
  const pending = openEpisode(service, ask, work.signal, refused)
  work.signal.addEventListener(
    'abort',
    () => {
      clearTimeout(deadline)
      source.removeEventListener('abort', cancel)
      void pending.then((grant) => grant?.close())
    },
    { once: true },
  )
  if (source.aborted) cancel()
  let claimed = false
  return async (attached: AbortSignal) => {
    if (claimed || work.signal.aborted) return
    claimed = true
    clearTimeout(deadline)
    source.removeEventListener('abort', cancel)
    attached.addEventListener('abort', cancel, { once: true })
    if (attached.aborted) cancel()
    const grant = await pending
    return work.signal.aborted ? undefined : grant
  }
}

/** The torrent the server chose for a Casa without Real-Debrid. */
export type LocalTorrent = {
  infoHash: string
  fileIdx: number | null
  trackers: string[]
}

/** What the engine plays: a torrent, an HTTPS file it relays (the seam a
 * Real-Debrid link goes through to have its bytes read: #1942, #1945, #1947,
 * #1948), or an HTTPS file it remuxes to HLS in a session of its own, for a
 * browser that cannot open the container or its audio (#1940). */
export type LocalSource =
  | { torrent: LocalTorrent }
  | { url: string }
  | { remux: string; session: string }

/** A playback-only URL. Keep the original address for subtitles, audio
 * switching, handoff and recovery. Only a known Motor advertises this. */
export async function nativeMatroska(
  local: LocalService,
  url: string,
  left: AbortSignal,
  failed: (reason: string, status?: number) => void,
  fetcher: Fetch = fetch,
) {
  left.throwIfAborted()
  if (!local.matroska || local.kind !== 'motor' || !url.startsWith('https://'))
    return undefined
  const path = local.base + 'filmes/matroska'
  const signal = AbortSignal.any([left, AbortSignal.timeout(1600)])
  try {
    const response = await fetcher(path, {
      method: 'POST',
      body: JSON.stringify({ url }),
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
    })
    signal.throwIfAborted()
    if (!response.ok) {
      failed('motor_refused', response.status)
      return undefined
    }
    const id = await response.text()
    signal.throwIfAborted()
    if (/^[A-Z2-7]{26}$/.test(id)) return path + '/' + id
    failed('motor_invalid')
  } catch {
    // Only the failure category is safe to record for a signed URL.
    left.throwIfAborted()
    failed(signal.aborted ? 'motor_timeout' : 'motor_unreachable')
  }
  return undefined
}

/** The engine's HLS session of a remuxed file. */
const hlsSession = (service: LocalService, session: string) =>
  service.base + 'hlsv2/' + encodeURIComponent(session)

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
  if ('remux' in source) {
    if (!service.remux) throw new TorrentUnavailable('remux')
    return (
      hlsSession(service, source.session) +
      '/master.m3u8?mediaURL=' +
      encodeURIComponent(source.remux)
    )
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

/** Drops the torrent, so nothing keeps seeding once playback closes, or ends
 * the remux session. (A closed tab cannot ask; the Motor drops a torrent a
 * minute after its last reader.) */
export function closeLocal(
  service: LocalService,
  source: LocalSource,
  fetcher: Fetch = fetch,
) {
  if ('remux' in source) {
    void fetcher(hlsSession(service, source.session), {
      method: 'DELETE',
      keepalive: true,
    }).catch(() => undefined)
    return
  }
  if (!('torrent' in source)) return
  const hash = source.torrent.infoHash.toLowerCase()
  void fetcher(service.base + hash + '/remove', { keepalive: true }).catch(
    () => undefined,
  )
}

/** A torrent's file in the engine on this computer. */
const ENGINE_TORRENT = /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{40}(?=\/\d+$)/

/** Gives the bytes a second the engine gets of the torrent played at a
 * `src`; none of anything else. `refused` hears the status of an engine that
 * does not say, once in a row for each torrent: it is asked twice a second. */
export function torrentSpeeds(
  refused: (status: number) => void,
  fetcher: Fetch = fetch,
) {
  let last = ''
  return async (src: string) => {
    const torrent = ENGINE_TORRENT.exec(src)?.[0]
    if (!torrent) return 0
    try {
      const response = await fetcher(torrent + '/stats.json', {
        cache: 'no-store',
      })
      if (!response.ok) {
        const refusal = `${torrent} ${response.status}`
        if (refusal !== last) refused(response.status)
        last = refusal
        return 0
      }
      last = ''
      const { downloadSpeed } = (await response.json()) as {
        downloadSpeed?: unknown
      }
      return typeof downloadSpeed === 'number' ? downloadSpeed : 0
    } catch {
      // An engine that stopped answering gives the film nothing either: the
      // stall it leads to is what gets reported.
      return 0
    }
  }
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

const MOTOR_KEY = 'finder-motor'

/** This browser found the Motor once: playing a Real-Debrid link, the site
 * may ask it for thumbnails (#1948) without Chrome asking the person first. */
export function rememberLocalService(
  storage: Storage | undefined,
  service: LocalService,
) {
  if (service.kind !== 'motor') return
  try {
    storage?.setItem(MOTOR_KEY, '1')
  } catch {
    // No storage: the Motor is asked again only for a torrent.
  }
}

/** Whether this browser found the Motor before, running now or not. */
export function metLocalService(storage: Storage | undefined) {
  try {
    return storage?.getItem(MOTOR_KEY) === '1'
  } catch {
    return false
  }
}

/** The Motor, when this browser found it before and it answers now; else
 * null, without touching the loopback. */
export async function knownLocalService(
  storage: Storage | undefined,
  fetcher: Fetch = fetch,
): Promise<LocalService | null> {
  if (!metLocalService(storage)) return null
  return findMotor(fetcher)
}

/** A seek-bar thumbnail: the frame from `startTime` (s) on. */
export type SeekThumbnail = { url: string; startTime: number }

/** The frames the Motor has made so far of the file at `src` (what the
 * player reads: the engine's torrent URL or a Real-Debrid link), in time
 * order; `done` once no more are coming. Null where it makes none: Stremio's
 * service, a Motor without ffmpeg, or one that stopped answering. */
export async function seekThumbnails(
  service: LocalService,
  src: string,
  duration: number,
  fetcher: Fetch = fetch,
): Promise<{
  frames: SeekThumbnail[]
  /** Seconds between two frames. */
  interval: number
  done: boolean
} | null> {
  if (service.kind !== 'motor') return null
  const root = service.base + 'filmes/thumbnails'
  const query = new URLSearchParams({ src, duration: String(duration) })
  try {
    const response = await fetcher(root + '?' + query.toString(), {
      cache: 'no-store',
    })
    if (!response.ok) return null
    const sheet = (await response.json()) as {
      key: string
      interval: number
      ready: number[]
      done: boolean
    }
    const frames = [...sheet.ready]
      .sort((a, b) => a - b)
      .map((i) => ({
        url: `${root}/${sheet.key}/${i}.jpg`,
        startTime: i * sheet.interval,
      }))
    return { frames, interval: sheet.interval, done: sheet.done }
  } catch {
    return null
  }
}

/** The Impressão do áudio (#1947) the Motor read from the file at `src`:
 * base64 of its points once `done`; null where it reads none (Stremio's
 * service, a Motor without ffmpeg or older than #1947). */
export async function audioFingerprint(
  service: LocalService,
  src: string,
  fetcher: Fetch = fetch,
): Promise<{ done: boolean; points?: string } | null> {
  if (service.kind !== 'motor') return null
  const query = new URLSearchParams({ src })
  try {
    const response = await fetcher(
      service.base + 'filmes/fingerprint?' + query.toString(),
      { cache: 'no-store' },
    )
    if (!response.ok) return null
    const reading = (await response.json()) as {
      done?: unknown
      points?: unknown
    }
    return {
      done: reading.done === true,
      points: typeof reading.points === 'string' ? reading.points : undefined,
    }
  } catch {
    return null
  }
}

const DECLINED_KEY = 'finder-motor-declined'

/** Whether the first title offers the Motor (#4919): a computer it runs on,
 * where this browser never found it and she has not said no. The loopback is
 * not asked: Chrome would ask her first. */
export function offersMotor(storage: Storage | undefined, agent?: string) {
  if (motorInstallers(agent).length === 0 || metLocalService(storage))
    return false
  try {
    return storage?.getItem(DECLINED_KEY) !== '1'
  } catch {
    // Storage that throws keeps no answer: like one with none.
    return true
  }
}

export function declineMotor(storage: Storage | undefined) {
  try {
    storage?.setItem(DECLINED_KEY, '1')
  } catch {
    // Without storage, the next title offers it again.
  }
}

/** How often the page asks for the Motor she went to install. */
const INSTALL_POLL_MS = 3000
/** How long an install takes before the page says what to check. */
const INSTALL_WAIT_MS = 90_000

/** After she goes to install the Motor (#4919): asks for it while this page is
 * in view, and at once when she is back, until it answers. `arrived` is called
 * once, for the first one that `takes` it; `late` says that it is taking long,
 * and the page still asks. */
export function awaitMotor(
  {
    takes = () => true,
    arrived,
    late,
  }: {
    takes?: (service: LocalService) => boolean
    arrived: (service: LocalService) => void
    late: () => void
  },
  fetcher: Fetch = fetch,
) {
  const stop = new AbortController()
  const { signal } = stop
  let asking = false
  async function ask() {
    if (asking || document.hidden) return
    asking = true
    const found = await findMotor(fetcher)
    asking = false
    if (signal.aborted || !found || !takes(found)) return
    end()
    arrived(found)
  }
  const poll = setInterval(() => void ask(), INSTALL_POLL_MS)
  const wait = setTimeout(late, INSTALL_WAIT_MS)
  function end() {
    stop.abort()
    clearInterval(poll)
    clearTimeout(wait)
  }
  window.addEventListener('focus', () => void ask(), { signal })
  document.addEventListener('visibilitychange', () => void ask(), { signal })
  return end
}

const REMUX_KEY = 'finder-motor-remux'

/** Whether this browser last found a Motor that remuxes: then it asks the
 * server to rank every container as playable from the first source on, so
 * the numbering of the sources holds for the whole play. */
export function rememberedRemux(storage: Storage | undefined) {
  try {
    return storage?.getItem(REMUX_KEY) === '1'
  } catch {
    return false
  }
}

export function rememberRemux(storage: Storage | undefined, on: boolean) {
  try {
    storage?.setItem(REMUX_KEY, on ? '1' : '0')
  } catch {
    // A storage that throws only costs the next play the MP4-first order.
  }
}

export type Installer = { label: string; href: string }

const download = (file: string) =>
  `https://github.com/YgorPerez/filmes/releases/download/${MOTOR_RELEASE}/${file}`

/** A TV, a stick or a console, whose browser may call itself a computer's. */
const NOT_A_COMPUTER =
  /Android|iPhone|iPad|CrOS|Macintosh|Mac OS X|\bTV\b|SmartTV|Web0S|Tizen|CrKey|Xbox/i

/** An Android tablet that asks for the computer's site says Linux: a finger is
 * its main pointer. */
const touchFirst = () =>
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

/** The installers for this computer, its own first; none where the Motor does
 * not run (#4919). No macOS installer (map #1932); a phone or TV plays
 * torrents in the app instead. */
export function motorInstallers(
  agent = navigator.userAgent,
  touch = touchFirst(),
): Installer[] {
  if (NOT_A_COMPUTER.test(agent)) return []
  if (/Windows/i.test(agent))
    return [
      {
        label: 'Baixar para Windows',
        href: download('filmes-motor-windows-amd64.msi'),
      },
    ]
  if (touch || !/Linux|X11/i.test(agent)) return []
  return [
    {
      label: 'Baixar para Linux',
      href: download('filmes-motor-linux-amd64.tar.gz'),
    },
    {
      label: 'Linux ARM',
      href: download('filmes-motor-linux-arm64.tar.gz'),
    },
  ]
}
