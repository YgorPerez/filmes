import { createHash } from 'node:crypto'
import { onTestFinished, vi } from 'vite-plus/test'
import { forgetAddonAnswers } from '../server/sources'
import type { Preparation } from './preparation'
import { hashOf } from './real-debrid'

export type TorBoxFile = {
  /** TorBox has it cached for anyone. */
  cached?: boolean
  /** The release as the addon lists it. */
  name?: string
  filename?: string
  /** Only the other addon lists it, once `late` lets it answer. */
  late?: boolean
  /** It is an NZB, and not a torrent. */
  usenet?: true
  /** The addon does not say which file of it: few do of an NZB. */
  unplaced?: true
  /** The other addon lists it too, once `late` lets it answer, and says that
   * it is in this place. */
  placedLate?: number
  /** What the torrent holds, by TorBox's ids; its only file without it. */
  files?: Record<number, string>
}

/** The address of an NZB, which may carry the key of its indexer. */
const nzbOf = (letter: string) =>
  `https://indexer.example/getnzb/${letter}?apikey=SECRET-indexer`
/** TorBox names an NZB by the MD5 of the link it was given. */
export const nzbHashOf = (letter: string) =>
  createHash('md5').update(nzbOf(letter)).digest('hex')

/** How TorBox refuses, with a message that goes nowhere. */
export const refusedBy =
  (status: number, error: string, headers?: HeadersInit) => () =>
    Response.json(
      { success: false, error, detail: 'SECRET message', data: null },
      { status, ...(headers && { headers }) },
    )
const answered = (data: unknown) =>
  Response.json({ success: true, error: null, detail: 'SECRET', data })

/** What TorBox calls each step of a download. */
const STATES = {
  queued: 'queued',
  going: 'downloading',
  ready: 'cached',
  stopped: 'stalled (no seeds)',
  refused: 'failed (Aborted)',
  cancelled: 'paused',
}
/** Its progress goes from 0 to 1, and its speed is in bytes a second. */
const progressOf = (step: Preparation, at = 0) => ({
  progress: typeof step === 'number' ? step / 100 : step === 'ready' ? 1 : at,
  download_speed: typeof step === 'number' ? 5_000_000 : 0,
})

/** TorBox, which keeps the account's torrents, with the files `listed` by the
 * letter of their hash, as an addon lists them. Any other service is down. */
export function fakeTorBox(listed: [string, TorBoxFile][]) {
  const files = Object.fromEntries(listed)
  /** The letter of each torrent of the account. */
  const torrents = new Map<number, string>()
  /** And of each NZB: TorBox numbers them apart. */
  const nzbs = new Map<number, string>()
  const steps = new Map<string, Preparation>()
  /** The last progress of each. */
  const reached = new Map<string, number>()
  const box = {
    torrents,
    nzbs,
    /** The calls it got, by path; the key's place is checked here. */
    log: [] as string[],
    keys: new Set<string>(),
    /** What a call gets instead, by its path. */
    hooks: new Map<
      string,
      (
        signal?: AbortSignal | null,
      ) => Promise<Response | void> | Response | void
    >(),
    /** How many looks at a new torrent find it still being prepared. */
    slow: 0,
    /** The letters it was asked to fetch, once for each time. */
    fetched: [] as string[],
    /** How it says that a torrent it does not have cached is going. */
    going: 'downloading',
    /** What the other addon waits for. */
    late: Promise.resolve(),
    /** The hashes another addon lists, which nobody has cached. */
    others: [] as string[],
    /** The NZBs another addon lists, which nobody has cached. */
    otherNzbs: [] as string[],
    /** The waits after each request too many. */
    waits: [] as number[],
    link: (letter: string) => `https://cdn.example/${letter}/film`,
    /** Moves the download of a file on. */
    prepares(letter: string, step: Preparation) {
      files[letter]!.cached = step === 'ready'
      if (typeof step === 'number') reached.set(letter, step / 100)
      if (step !== 'cancelled') return void steps.set(letter, step)
      steps.delete(letter)
      for (const kept of [torrents, nzbs])
        for (const [id, one] of kept) if (one === letter) kept.delete(id)
    },
  }
  /** TorBox never gives an id again. */
  let made = 0
  let madeNzbs = 0
  const nzbLetters = new Map(
    listed.map(([letter]) => [nzbHashOf(letter), letter]),
  )
  const letterOf = (hash: string) =>
    nzbLetters.get(hash) ?? (hash.length === 40 ? hash[0]!.toLowerCase() : '')
  const nameOf = (letter: string) =>
    files[letter]?.filename ?? `${letter}.1080p.mkv`
  const cache = (hashes: string[], length: number) => {
    if (hashes.length > 100) throw new Error('too many hashes at once')
    if (hashes.some((hash) => hash.length !== length))
      throw new Error('the hash of another kind')
    return answered(
      hashes
        .filter((hash) => files[letterOf(hash)]?.cached)
        .map((hash) => ({ name: 'Release', size: 1, hash })),
    )
  }
  const add = (form: FormData) => {
    const letter = letterOf((form.get('magnet') as string).slice(-40))
    if (form.get('add_only_if_cached') !== 'true') box.fetched.push(letter)
    else if (!files[letter]?.cached)
      return refusedBy(404, 'DOWNLOAD_NOT_CACHED')()
    made = Math.max(made, ...torrents.keys()) + 1
    const id = made
    torrents.set(id, letter)
    return answered({ torrent_id: id, hash: hashOf(letter), auth_id: 'SECRET' })
  }
  /** How a download stands, as a test says or as TorBox does by itself. */
  const goingOf = (letter: string) => {
    const step = steps.get(letter)
    if (step === undefined) return { download_state: box.going }
    return {
      download_state: STATES[typeof step === 'number' ? 'going' : step],
      ...progressOf(step, reached.get(letter)),
    }
  }
  const item = (letter: string | undefined, about: object) => {
    if (!letter) return refusedBy(404, 'ITEM_NOT_FOUND')()
    const cached = files[letter]?.cached === true
    const ready = cached && box.slow-- <= 0
    return answered({
      ...about,
      ...(cached ? { download_state: 'cached' } : goingOf(letter)),
      download_present: ready,
      download_finished: ready,
      files: ready
        ? Object.entries(files[letter]?.files ?? { 0: nameOf(letter) }).map(
            ([file, name]) => ({
              id: Number(file),
              name: `Release/${name}`,
              short_name: name,
            }),
          )
        : null,
    })
  }
  const torrent = (id: number) => {
    const letter = torrents.get(id)
    return item(letter, { id, hash: hashOf(letter ?? '') })
  }
  const control = (body: string) => {
    const { torrent_id, operation } = JSON.parse(body) as {
      torrent_id: number
      operation: string
    }
    if (operation !== 'delete') throw new Error(`unexpected: ${operation}`)
    return torrents.delete(torrent_id)
      ? answered(null)
      : refusedBy(404, 'ITEM_NOT_FOUND')()
  }
  /** Its Usenet: the same answers, by other names. */
  const usenet: Record<
    string,
    (asked: URLSearchParams, init: RequestInit) => Response
  > = {
    checkcached: (asked) => cache(asked.get('hash')!.split(','), 32),
    createusenetdownload: (_, { body }) => {
      const form = body as FormData
      const letter = listed.find(([one]) => nzbOf(one) === form.get('link'))![0]
      if (form.get('add_only_if_cached') !== 'true') box.fetched.push(letter)
      else if (!files[letter]?.cached)
        return refusedBy(404, 'DOWNLOAD_NOT_CACHED')()
      madeNzbs = Math.max(madeNzbs, ...nzbs.keys()) + 1
      const id = madeNzbs
      nzbs.set(id, letter)
      return answered({ usenetdownload_id: id, auth_id: 'SECRET' })
    },
    myitem: (asked) => {
      const id = Number(asked.get('id'))
      const letter = nzbs.get(id)
      return item(letter, { id, original_url: nzbOf(letter ?? '') })
    },
    mylist: () =>
      answered(
        [...nzbs].map(([id, letter]) => ({ id, hash: nzbHashOf(letter) })),
      ),
    requestdl: (asked) => {
      if (asked.get('redirect') === 'true') throw new Error('a redirect')
      box.keys.add(asked.get('token')!)
      const letter = nzbs.get(Number(asked.get('usenet_id')))!
      return answered(`${box.link(letter)}/${asked.get('file_id')}`)
    },
    controlusenetdownload: (_, { body }) => {
      const { usenet_id, operation } = JSON.parse(body as string) as {
        usenet_id: number
        operation: string
      }
      if (operation !== 'delete') throw new Error(`unexpected: ${operation}`)
      return nzbs.delete(usenet_id)
        ? answered(null)
        : refusedBy(404, 'ITEM_NOT_FOUND')()
    },
  }
  const answer = (path: string, url: URL, init: RequestInit) => {
    const asked = (name: string) => url.searchParams.get(name)
    switch (path) {
      case 'torrents/checkcached':
        return cache(asked('hash')!.split(','), 40)
      case 'torrents/createtorrent':
        return add(init.body as FormData)
      case 'torrents/myitem':
        return torrent(Number(asked('id')))
      case 'torrents/mylist':
        return answered(
          [...torrents].map(([id, letter]) => ({ id, hash: hashOf(letter) })),
        )
      case 'torrents/requestdl': {
        if (asked('redirect') === 'true') throw new Error('a redirect')
        box.keys.add(asked('token')!)
        const letter = torrents.get(Number(asked('torrent_id')))!
        return answered(`${box.link(letter)}/${asked('file_id')}`)
      }
      case 'torrents/controltorrent':
        return control(init.body as string)
      case 'user/me':
        return answered({ email: 'casa', plan: 2 })
      default:
        throw new Error(`unexpected call: ${path}`)
    }
  }
  const called = async (url: URL, init: RequestInit) => {
    const path = url.pathname.replace('/v1/api/', '')
    if (url.searchParams.has('token') && !path.endsWith('/requestdl'))
      throw new Error('the key in an address')
    if (path !== 'user/me') box.log.push(path)
    const bearer = new Headers(init.headers).get('authorization')
    if (bearer) box.keys.add(bearer.replace('Bearer ', ''))
    const nzb = usenet[path.replace('usenet/', '')]
    const hooked = await box.hooks.get(path)?.(init.signal)
    if (hooked) return hooked
    return path.startsWith('usenet/') && nzb
      ? nzb(url.searchParams, init)
      : answer(path, url, init)
  }
  /** The streams of each addon, by its host. */
  const streams = (late: boolean) =>
    listed
      .filter(([, file]) => (file.late ?? false) === late)
      .map(([letter, { name, usenet, unplaced }]) => ({
        name: late ? 'Brazuca' : 'Torrentio',
        title: name ?? 'Filme Dublado 1080p',
        ...(usenet ? { nzbUrl: nzbOf(letter) } : { infoHash: hashOf(letter) }),
        ...(!unplaced && { fileIdx: 0 }),
        behaviorHints: { filename: nameOf(letter) },
      }))
  const addons: Record<string, () => Promise<object[]>> = {
    'torrentio.test': async () => streams(false),
    'brazuca.test': async () => {
      await box.late
      const others = box.others.map((infoHash) => ({
        name: 'Brazuca 480p',
        title: 'Filme 480p',
        infoHash,
        fileIdx: 0,
      }))
      const nzbs = box.otherNzbs.map((name) => ({
        name: 'Brazuca 480p',
        title: 'Filme 480p',
        nzbUrl: nzbOf(name),
      }))
      const placed = listed.flatMap(([letter, { name, placedLate }]) =>
        placedLate === undefined
          ? []
          : {
              name: 'Brazuca',
              title: name ?? 'Filme Dublado 1080p',
              infoHash: hashOf(letter),
              fileIdx: placedLate,
              behaviorHints: { filename: nameOf(letter) },
            },
      )
      return [...streams(true), ...placed, ...others, ...nzbs]
    },
  }
  forgetAddonAnswers()
  // The pause between two looks at a torrent passes at once, and so do the
  // waits after a request too many.
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    const limited = ms !== undefined && [1000, 2000, 4000].includes(ms)
    if (limited) box.waits.push(ms)
    return wait(then, limited || ms === 500 ? 0 : ms)
  })
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    const listing = addons[url.host]
    if (listing) {
      if (
        new Headers(init.headers).has('authorization') ||
        input.includes('fake-')
      )
        throw new Error('unexpected addon credential')
      return Response.json({ streams: await listing() })
    }
    if (url.host !== 'api.torbox.app')
      return new Response(null, { status: 503 })
    return called(url, init)
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return box
}
