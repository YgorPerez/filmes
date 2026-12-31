// A signed-in browser that sends a film to a Chromecast which still starts (#4334): through the app, its real login and
// the real resolver. Only the addon and the debrid are made up. A test that uses it keeps its engine in SQLite.
import { expect, vi } from 'vite-plus/test'

import {
  acceptPlaybackTerms,
  PLAYBACK_TERMS,
  setHouseholdDebrid,
} from '@filmes/engine'
import { PAGE_PROFILE } from '@filmes/finder/web-profile'
import type { Fixture } from '../../packages/engine/test/fixture.ts'
import { fakeReceiver } from './fake-cast'
import { AS_BRUNO, CASA, ORIGIN, site } from './profile-site'
import { debridClient } from '../server/debrid-clients'
import { castTv } from '../src/ui/tv-page/cast'
import type { Player } from '../src/ui/tv-page/player'
import { readMessages } from '../src/ui/tv-page/words'

export const FILM = 'tt9000102'
export const PLACE = { position: 60_000 }
export const MARK = { 'x-finder-device': 'chromecast' }
export type Asked = Record<string, unknown>
const HASH = 'a'.repeat(40)
/** The link the debrid gives the nth time. */
export const linkOf = (nth: number) => `https://cdn.example/private.mp4?${nth}`

let keys = 0
/** A signed-in browser whose Casa has a debrid with the film ready. */
export async function chromecasts(
  fixture: Fixture,
  service: 'real-debrid' | 'torbox' = 'real-debrid',
) {
  const secret = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
  vi.stubEnv('FILMES_DEBRID_CHAVE', secret.FILMES_DEBRID_CHAVE)
  const it = await site(fixture)
  const waiting = new Set<() => void>()
  const happened = () => {
    for (const look of waiting) look()
  }
  /** Waits for what these stand-ins do or hear, however long it takes. */
  const until = (isSo: () => boolean) =>
    new Promise<void>((resolve) => {
      const look = () => {
        if (!isSo()) return
        waiting.delete(look)
        resolve()
      }
      waiting.add(look)
      look()
    })
  vi.stubEnv('FILMES_CAST_RECEIVER', 'ABCD1234')
  const { serveTv } = await import('../src/platform/households')
  const stages = await import('../server/playback-stages')
  stages.closeServerStages()
  await fixture.ok(
    acceptPlaybackTerms({
      household: CASA,
      person: 'vera',
      version: PLAYBACK_TERMS.version,
      token: null,
    }),
    {},
    { owner: 'vera', account: it.accounts['vera']! },
  )
  const debrid = (service: 'real-debrid' | 'torbox' = 'real-debrid') =>
    fixture.ok(
      setHouseholdDebrid({ household: CASA, service, key: `early-${++keys}` }),
      secret,
      AS_BRUNO,
    )
  await debrid(service)

  /** How often the debrid gave the link, and what it waits for or says. */
  const links = {
    opened: 0,
    download: linkOf,
    gate: undefined as Promise<void> | undefined,
    refuses: false,
  }
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const { host, pathname } = new URL(input)
    if (host === 'torrentio.test')
      return Response.json({
        streams: [
          {
            name: 'Torrentio 1080p',
            infoHash: HASH,
            fileIdx: 0,
            behaviorHints: { filename: 'Film.2021.1080p.H264.AAC.mp4' },
          },
        ],
      })
    if (host !== 'api.real-debrid.com')
      return new Response(null, { status: 503 })
    if (pathname.endsWith('/torrents'))
      return Response.json([{ id: 'T', hash: HASH, status: 'downloaded' }])
    if (pathname.endsWith('/info/T'))
      return Response.json({
        hash: HASH,
        status: 'downloaded',
        files: [{ id: 1, path: '/film.mp4', selected: 1 }],
        links: ['https://real-debrid.com/d/a'],
      })
    if (!pathname.endsWith('/unrestrict/link'))
      return new Response(null, { status: 404 })
    const nth = (links.opened += 1)
    happened()
    const { refuses } = links
    await links.gate
    return refuses
      ? new Response(null, { status: 503 })
      : Response.json({ download: links.download(nth), filesize: 1e9 })
  })

  type Browser = typeof it.vera
  const send = (
    browser: Browser,
    action: string,
    body: object,
    more: Record<string, string>,
    signal?: AbortSignal,
  ) => {
    const { headers } = browser.request('/')
    for (const [name, value] of Object.entries(more)) headers.set(name, value)
    const asked = new Request(`${ORIGIN}/api/tv/${action}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal,
    })
    return it.scope
      .withRequestScope(() => serveTv(asked, action))
      .then((answer) => browser.keep(answer))
  }
  /** What the site sends once she chose a device. */
  const chooses = async (early?: object, film = FILM) => {
    const drawn = { [PAGE_PROFILE]: await it.vera.inUse() }
    const body = { household: CASA, film, early }
    const answer = await send(it.vera, 'transmissao', body, drawn)
    expect(answer.status).toBe(200)
    const said = await answer.text()
    // Only the code goes over the Cast channel.
    expect(Object.keys(JSON.parse(said) as object)).toEqual(['code'])
    return (JSON.parse(said) as { code: string }).code
  }
  const ends = async (code: string) => {
    const drawn = { [PAGE_PROFILE]: await it.vera.inUse() }
    await send(it.vera, 'transmissao', { end: code }, drawn)
  }
  /** A Chromecast with Finder's receiver on it, which has just started. */
  function receiver(browser = it.browser()) {
    const { context, on } = fakeReceiver()
    const asked: [string, Asked][] = []
    const answers: [string, number][] = []
    const played: string[] = []
    const player: Player = {
      heard: () => undefined,
      height: () => 0,
      open: async (url) => {
        played.push(url)
        happened()
      },
      play: async () => true,
      pause: () => undefined,
      seek: () => undefined,
      now: () => ({
        playing: played.length > 0,
        position: 60_000,
        duration: 900_000,
        buffering: false,
      }),
      delaySubtitles: () => undefined,
      subtitles: () => undefined,
      close: () => undefined,
    }
    castTv({
      readMessages,
      context,
      player,
      show: { casting: () => undefined, stage: () => undefined },
      dress: () => undefined,
      request: (async (url: string, { body, headers, signal }: RequestInit) => {
        const action = url.replace('/api/tv/', '')
        asked.push([action, JSON.parse(body as string) as Asked])
        happened()
        const answer = await send(
          browser,
          action,
          asked.at(-1)![1],
          headers as Record<string, string>,
          signal ?? undefined,
        )
        answers.push([action, answer.status])
        happened()
        return answer
      }) as typeof fetch,
    })
    return {
      browser,
      on,
      asked,
      played,
      answers,
      takes: (code: string, more: object = { position: 60_000 }) =>
        on.hears({
          type: 'title',
          film: FILM,
          code,
          named: { title: 'O Filme' },
          ...more,
        }),
      /** What it plays is the `nth` link of the debrid. */
      plays: async (nth: number) => {
        await until(() => played.length > 0)
        expect(played).toEqual([linkOf(nth)])
      },
      asks: (action: string) => until(() => asked.some(([a]) => a === action)),
      /** The server answered what it asked to play. */
      hears: (status: number) =>
        until(() =>
          answers.some(([a, said]) => a === 'resolver' && said === status),
        ),
      ends: () => on.event('shutdown'),
    }
  }
  const looked = async (times: number) => {
    await until(() => links.opened >= times)
    expect(links.opened).toBe(times)
  }
  /** The server wrote `line` in its log. */
  const logs = (line: string) => {
    const log = vi.mocked(console.log)
    log.mockImplementation(happened)
    return until(() =>
      log.mock.calls.some(([said]) => String(said).includes(line)),
    )
  }
  const resumes = () =>
    stages
      .serverStages()
      .report()
      .resumes.reduce((sum, { count }) => sum + count, 0)
  /** What a receiver asks first, which one did for real. */
  const asksFirst = async () => {
    const before = links.opened
    const tv = receiver()
    tv.takes(await chooses(PLACE))
    await tv.plays(before + 1)
    tv.ends()
    return tv.asked.find(([action]) => action === 'resolver')![1]
  }
  /** A receiver with its grant, while the early search goes on. */
  const starts = async (ready = async () => {}) => {
    const code = await chooses(PLACE)
    await ready()
    const tv = it.browser()
    const traded = await send(tv, 'receber', { code, film: FILM }, MARK)
    const { play } = (await traded.json()) as { play: string }
    expect(play).toBeDefined()
    const resolves = (body: Asked, by = play) =>
      send(tv, 'resolver', { ...body, play: by }, MARK)
    return { resolves }
  }
  /** The same, whose file is the debrid's `nth` link. */
  const waits = async () => {
    const nth = links.opened + 1
    const { resolves } = await starts(() => looked(nth))
    return { nth, resolves }
  }
  return {
    ...it,
    debrid,
    /** The debrid's, as the server names it. */
    account: () =>
      debridClient({ service: 'real-debrid', key: `early-${keys}` })!.account,
    key: () => `early-${keys}`,
    links,
    send,
    chooses,
    ends,
    receiver,
    looked,
    logs,
    resumes,
    asksFirst,
    starts,
    waits,
  }
}

/** The same, on a clock that only the test moves. The receiver gives the early
 * search a second before its own begins, and on a busy machine that second
 * would pass by itself. */
export async function stillChromecasts(
  ...asked: Parameters<typeof chromecasts>
) {
  const it = await chromecasts(...asked)
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout'],
    now: Date.now(),
  })
  return it
}
