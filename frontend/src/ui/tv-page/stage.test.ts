import type { TvFrame, TvReply } from '@filmes/finder/live'
import { receiver } from '@filmes/finder/receiver'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { titleSources } from './converted-sources'
import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import { tvKey } from './keys'
import { SLOW_LAST_FILE } from '../../../test/slow-last-file'
import type { Player } from './player'
import {
  type Answer,
  type Casa,
  type Profile,
  tvSite,
  type Unlocked,
} from './site'
import { readMessages } from './words'
import { Stage } from './stage'

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const tastes = {
  preferredAudioLanguage: 'original',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: ['en'],
  autoplay: true,
  autoSkip: false,
  maxResolution: 0,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleSize: 'medium',
  subtitleStyle: 'white',
  subtitleAutosync: false,
  subtitleEdge: 'outline',
  subtitleBackground: 0,
  subtitleFont: 'sans',
  subtitlePosition: 'bottom',
}
const profile = (person: string, more: Partial<Profile> = {}): Profile => ({
  person,
  name: person[0]!.toUpperCase() + person.slice(1),
  playbackProfile: tastes,
  ...more,
})

type Body = Record<string, unknown>
type ToFilm = typeof import('./converted-film').convertedFilm
const ok = (body: unknown): Answer => ({ status: 200, body })

/** A TV with a player that opens what `opens` says, and a site that answers
 * as the server does. */
function tv(
  given: {
    casa?: Partial<Casa>
    /** The site could not say which Casa it is. */
    noCasa?: string
    tastes?: Partial<Profile['playbackProfile']>
    site?: Record<string, (body: Body) => Answer | Promise<Answer>>
    opens?: (url: string) => string | undefined
    sound?: () => boolean
    unlock?: (pin: string) => Unlocked | Promise<Unlocked>
    /** What the converter's pieces play as, here: nothing by itself. */
    film?: ToFilm
    kind?: TestedTvKind
  } = {},
) {
  const casa: Casa = {
    household: 'casa-do-bruno',
    name: 'Casa do Bruno',
    playback: true,
    profiles: [
      profile('bruno', { playbackProfile: { ...tastes, ...given.tastes } }),
      profile('ana', { locked: true }),
      profile('caio'),
    ],
    ...given.casa,
  }
  const said: TvFrame[] = []
  const asked: [string, Body][] = []
  const video = {
    url: '',
    playing: false,
    position: 0,
    duration: 0,
    subtitles: '',
  }
  const player: Player = {
    heard: () => undefined,
    height: () => 0,
    delaySubtitles: () => undefined,
    async open(url, at, film) {
      const reason = film ? undefined : given.opens?.(url)
      Object.assign(video, {
        url: film ? 'converted ' + url : url,
        playing: false,
        position: at,
        duration: 1_000_000,
        subtitles: '',
      })
      return reason
    },
    async play() {
      video.playing = given.sound?.() ?? true
      return video.playing
    },
    pause: () => void (video.playing = false),
    seek: (to) => void (video.position = to),
    now: () => ({
      playing: video.playing,
      position: video.position,
      duration: video.duration,
      buffering: false,
    }),
    subtitles: (url = '') => void (video.subtitles = url),
    close: () => Object.assign(video, { url: '', playing: false, position: 0 }),
  }
  let revision = 1
  const answers: Record<string, (body: Body) => Answer | Promise<Answer>> = {
    posicao: ({ position }) =>
      ok({
        position: position ?? 120_000,
        revisions: [position === undefined ? revision : ++revision],
      }),
    transmitir: () => ok([{ film: 'tt1', title: 'Filme' }]),
    resolver: ({ from }) =>
      Number(from) < 3
        ? ok({ url: `file-${Number(from) + 1}`, next: Number(from) + 1 })
        : { status: 404, body: { error: 'no_source' } },
    legendas: () => ok({ subtitles: [] }),
    assistida: () => ok({}),
    desfecho: () => ({ status: 204, body: null }),
    ...given.site,
  }
  const machine = receiver(casa.household)
  const lock = vi.fn<() => Promise<Answer>>(async () => ok({}))
  const on = new Stage({
    readMessages,
    receiver: machine,
    say: (frames) => void said.push(...frames),
    site: {
      casa: async () => (given.noCasa ? { error: given.noCasa } : casa),
      unlock: async (_, pin) => (given.unlock ?? (() => 'opened'))(pin),
      lock,
      asking: async (action, body, cancel) => {
        asked.push([action, body as Body])
        const answer = answers[action]!(body as Body)
        if (!cancel) return answer
        const none = new Promise<null>((resolve) =>
          cancel.signal.addEventListener('abort', () => resolve(null)),
        )
        return Promise.race([answer, none])
      },
    },
    player,
    capabilities: async () => ({ video: ['H.264'] }),
    sources: (ask, body) =>
      titleSources(ask, body, async () => given.film ?? (() => undefined)),
    kind: given.kind,
    changed: () => undefined,
  })
  const settle = () => vi.advanceTimersByTimeAsync(0)
  async function hears(frame: TvReply) {
    const step = machine.receive(frame)
    said.push(...step.say)
    if (step.act) on.act(step.act)
    await settle()
  }
  const opened = () =>
    hears({
      type: 'opened',
      id: 'tv',
      remotes: ['bb', 'cc'].map((id) => ({ id, name: id, connected: true })),
    })
  const title = {
    type: 'title',
    film: 'tt1',
    chooser: 'bruno',
    controller: 'bb',
  } as const
  const last = <T extends TvFrame['type']>(type: T) =>
    said
      .filter((f): f is Extract<TvFrame, { type: T }> => f.type === type)
      .at(-1)
  /** What was asked of one operation. */
  const of = (action: string) =>
    asked.filter(([name]) => name === action).map(([, body]) => body)
  const saves = () => of('posicao').filter((body) => 'position' in body)
  return {
    on,
    video,
    player,
    said,
    hears,
    opened,
    title,
    last,
    of,
    saves,
    lock,
    settle,
    answered: () => said.flatMap((f) => (f.type === 'title' ? [f.answer] : [])),
  }
}
async function playing(given?: Parameters<typeof tv>[0], sent: object = {}) {
  const set = tv(given)
  await set.opened()
  await set.hears({ ...set.title, ...sent })
  return set
}
const episode = {
  film: 'tt2',
  episodeId: 'tt21',
  season: 1,
  episode: 1,
} as const
const second = { episode: 'tt22', season: 1, number: 2, code: 'T1E2' }
const series = {
  resolver: ({ episode: number }: Body) =>
    ok({
      url: `episode-${String(number)}`,
      next: 1,
      ...(number === 1 && { nextEpisode: second }),
    }),
}

test('the receiver shows the Brazilian rating once and gives way to the remote', async () => {
  const { on, of } = await playing({
    site: {
      resolver: () =>
        ok({ url: 'file-1', next: 1, details: { brazilianRating: '12' } }),
    },
  })
  expect(of('resolver')[0]).toMatchObject({ details: true })
  expect(on.shown().rating).toBe('12')
  on.key('up')
  expect(on.shown().rating).toBeUndefined()
  await vi.advanceTimersByTimeAsync(4100)
  expect(on.shown().rating).toBeUndefined()
})

test('a title plays as whoever sent it, from where she stopped, with no question', async () => {
  const { video, answered, last, of, on } = await playing()
  expect(answered()).toEqual(['opening'])
  expect(video).toMatchObject({
    url: 'file-1',
    playing: true,
    position: 120_000,
  })
  expect(on.shown()).toMatchObject({ view: { at: 'playing', name: 'Filme' } })
  expect(last('viewing')).toEqual({ type: 'viewing', attendees: ['bruno'] })
  expect(last('state')).toMatchObject({ film: 'tt1', playing: true })
  expect(of('resolver')[0]).toMatchObject({
    attendees: ['bruno'],
    chooser: 'bruno',
    browser: true,
    from: 0,
    capabilities: { video: ['H.264'] },
  })
})

test('a slow direct open changes only a later resume on this receiver (#4929)', async () => {
  const slow = 'a'.repeat(64)
  const fast = 'b'.repeat(64)
  const observed = {
    [slow]: { slowDirect: true },
    [fast]: { promptDirect: true },
  }
  let position = 120_000
  const set = await playing({
    opens(url) {
      vi.advanceTimersByTime(url === 'slow' ? 9500 : 300)
      return undefined
    },
    site: {
      posicao: () => ok({ position, revisions: [1] }),
      resolver: (body) =>
        body.observed || body.from
          ? ok({ url: 'fast', fileId: fast, next: body.from ? 2 : 1 })
          : ok({ url: 'slow', fileId: slow, next: 1 }),
    },
  })
  const { on, video, of, player, settle, hears, title } = set
  expect(video.url).toBe('slow')
  player.heard({ failed: 'media_stalled' })
  await settle()
  expect(of('resolver').map((body) => body.observed)).toEqual([
    undefined,
    undefined,
  ])
  async function reopen(more: object = {}) {
    on.key('back')
    await settle()
    await hears({ ...title, ...more })
    return of('resolver').at(-1)?.observed
  }
  expect(await reopen()).toEqual(observed)
  expect(video.url).toBe('fast')
  expect(
    of('desfecho')
      .filter((body) => body.played)
      .map((body) => body.firstFrame),
  ).toEqual([9500, 300, 300])
  vi.setSystemTime(Date.now() + 16 * 60_000)
  expect(await reopen()).toBeUndefined()
  position = 0
  expect(await reopen()).toBeUndefined()
  position = 120_000
  expect(await reopen(episode)).toBeUndefined()
})

test('Ver na TV starts where the phone stopped, not where the server knows', async () => {
  const { video } = await playing({}, { position: 700_000 })
  expect(video.position).toBe(700_000)
})

test('a locked profile asks for the PIN, typed on the TV with the arrows and OK', async () => {
  const { on, answered, video, settle, last } = await playing(
    { unlock: (pin) => (pin === '1205' ? 'opened' : { code: 'pin' }) },
    { chooser: 'ana' },
  )
  expect(answered()).toEqual(['asking'])
  expect(last('screen')?.field).toMatchObject({ secret: true, numeric: true })
  // 1, 2, 0 and 5, from the 1.
  for (const key of [
    'ok',
    'right',
    'ok',
    'down',
    'down',
    'down',
    'ok',
  ] as const)
    on.key(key)
  expect(on.shown().question).toMatchObject({ typed: 3 })
  for (const key of ['up', 'up', 'ok'] as const) on.key(key)
  await settle()
  expect(answered()).toEqual(['asking', 'opening'])
  expect(video.playing).toBe(true)
})

test('the phone types the PIN: a wrong one says so, and leaving locks the profile again', async () => {
  const { on, hears, video, lock, settle } = await playing(
    { unlock: (pin) => (pin === '0482' ? 'opened' : { code: 'pin' }) },
    { chooser: 'ana' },
  )
  await hears({ type: 'text', value: '1111' })
  expect(on.shown().question).toMatchObject({
    typed: 0,
    trouble: 'Confira o PIN e tente de novo.',
  })
  await hears({ type: 'text', value: '0482' })
  expect(video.playing).toBe(true)
  expect(lock).not.toHaveBeenCalled()
  on.key('back')
  await settle()
  expect(lock).toHaveBeenCalledOnce()
})

test('a gateway that answers in the place of the PIN leaves the keypad working', async () => {
  const replies = [
    () => new Response('<h1>Too many</h1>', { status: 429 }),
    () => Response.json({ confirmed: true }),
  ]
  const site = tvSite(async () => replies.shift()!())
  const { on, hears, video, settle } = await playing(
    { unlock: (pin) => site.unlock('ana', pin) },
    { chooser: 'ana' },
  )
  await hears({ type: 'text', value: '0482' })
  await settle()
  expect(on.shown().question).toMatchObject({
    typed: 0,
    trouble: 'Muitas tentativas. Tente de novo em 1 minuto.',
  })
  await hears({ type: 'text', value: '0482' })
  await settle()
  expect(video.playing).toBe(true)
})

test('Back at the PIN refuses the title', async () => {
  const { on, answered } = await playing({}, { chooser: 'ana' })
  expect(on.key('back')).toBe(true)
  expect(answered()).toEqual(['asking', 'declined'])
  expect(on.shown().question).toBeUndefined()
  // With nothing on, Back is the browser's.
  expect(on.key('back')).toBe(false)
})

test("another profile's title takes the place of the first with nothing asked on the TV", async () => {
  const { on, hears, last, video, saves } = await playing()
  const { generation, sample } = last('state')!
  video.position = 300_000
  await hears({
    type: 'replace',
    film: 'tt3',
    chooser: 'caio',
    controller: 'cc',
    position: 5000,
    generation,
    sample,
  })
  expect(on.shown().question).toBeUndefined()
  expect(saves()).toMatchObject([{ film: 'tt1', position: 300_000 }])
  expect(video).toMatchObject({ playing: true, position: 5000 })
  expect(last('viewing')?.attendees).toEqual(['caio'])
})

test.each([
  [
    'gateway_error',
    'O serviço do Finder falhou ao buscar a fonte. Espere um minuto e tente novamente.',
  ],
  ['network_error', 'A conexão com o Finder caiu. Tente novamente.'],
])(
  'with no word on the Casa, the TV says whose failure it was: %s (#4671)',
  async (noCasa, failure) => {
    const { on, video } = await playing({ noCasa })
    expect(on.shown()).toMatchObject({ failure })
    expect(video.playing).toBe(false)
  },
)

test('a title stuck as it opens gives its place, and its late answer takes nothing over (#4921)', async () => {
  let late: (answer: Answer) => void = () => undefined
  const { hears, opened, title, video, said, last, settle } = tv({
    site: {
      resolver: ({ film }) =>
        film === 'tt1'
          ? new Promise((answer) => (late = answer))
          : ok({ url: 'second', next: 1 }),
    },
  })
  await opened()
  await hears(title)
  expect(last('idle')).toMatchObject({ loading: { film: 'tt1' } })
  await hears({ ...title, film: 'tt2', controller: 'cc', replace: true })
  expect(said).toContainEqual({
    type: 'replaced',
    controller: 'bb',
    film: 'tt1',
  })
  expect(video).toMatchObject({ url: 'second', playing: true })
  late(ok({ url: 'first', next: 1 }))
  await settle()
  expect(video.url).toBe('second')
  expect(last('state')).toMatchObject({ film: 'tt2' })
})

test('of two titles sent in a row the last one plays, whatever was asked for the first', async () => {
  const { hears, opened, title, video, on, answered } = tv()
  await opened()
  await Promise.all([
    hears({ ...title, chooser: 'ana' }),
    hears({ ...title, film: 'tt2', chooser: 'caio', replace: true }),
  ])
  // Ana's profile has a PIN, which is not asked for Caio's title.
  expect(on.shown().question).toBeUndefined()
  expect(video.playing).toBe(true)
  expect(answered()).toEqual(['opening'])
})

/** One that plays, whose place the site takes no more, with `status`. */
async function unsaved(status?: number) {
  let up = true
  const set = await playing({
    site: {
      posicao: ({ position }) => {
        if (up || position === undefined)
          return ok({ position: 0, revisions: [1] })
        return status === undefined ? null : { status, body: null }
      },
    },
  })
  up = false
  set.video.position = 300_000
  return set
}

test('a title its sender confirmed comes in though the place of the first cannot be saved', async () => {
  for (const status of [undefined, 403, 503]) {
    const { hears, title, video, answered } = await unsaved(status)
    await hears({ ...title, film: 'tt3', controller: 'cc', replace: true })
    expect(answered()).toEqual(['opening', 'opening'])
    expect(video).toMatchObject({ playing: true, position: 0 })
    // It was tried first, and the log says why it was not kept.
    expect(console.warn).toHaveBeenCalledWith(
      'TV page: place not saved',
      status ?? 'no answer',
    )
  }
})

test('one a remote from before sent, over a place that cannot be saved, does not', async () => {
  const { hears, last, video, answered } = await unsaved()
  const { generation, sample } = last('state')!
  await hears({
    type: 'replace',
    film: 'tt3',
    chooser: 'bruno',
    controller: 'bb',
    position: 0,
    generation,
    sample,
  })
  expect(answered()).toEqual(['opening', 'declined'])
  expect(video).toMatchObject({ url: 'file-1', playing: true })
})

test('the place is saved on pause, after a jump and on leaving, each over the revisions of the last', async () => {
  const { on, video, saves, settle } = await playing()
  video.position = 200_000
  on.key('ok')
  await settle()
  expect(video.playing).toBe(false)
  on.key('right')
  on.key('right')
  await vi.advanceTimersByTimeAsync(2000)
  on.key('back')
  await settle()
  // Nothing moved after the jump, so leaving had nothing new to say.
  expect(saves()).toMatchObject([
    { position: 200_000, revisions: [1], duration: 1_000_000 },
    { position: 220_000, revisions: [2] },
  ])
  expect(video.url).toBe('')
})

test('a place that another device took is not written over', async () => {
  const { on, video, saves, settle } = await playing({
    site: {
      posicao: ({ position }) =>
        position === undefined
          ? ok({ position: 0, revisions: [1] })
          : { status: 400, body: {} },
    },
  })
  video.position = 200_000
  on.key('pause')
  await settle()
  video.position = 210_000
  on.key('back')
  await vi.advanceTimersByTimeAsync(120_000)
  expect(saves()).toHaveLength(1)
})

test.each<[string, Answer]>([
  ['no reply', null],
  ['none in time', { status: 0, body: null }],
  ['the page of a gateway', { status: 502, body: null }],
  ['a success nobody can read', { status: 200, body: null }],
])('a place met by %s is tried again after leaving', async (_, answer) => {
  let up = false
  const { on, video, saves } = await playing({
    site: {
      posicao: ({ position }) =>
        position === undefined
          ? ok({ position: 0, revisions: [1] })
          : up
            ? ok({ position, revisions: [2] })
            : answer,
    },
  })
  video.position = 200_000
  on.key('back')
  up = true
  await vi.advanceTimersByTimeAsync(90_000)
  expect(saves()).toMatchObject([
    { position: 200_000, revisions: [1] },
    { position: 200_000, revisions: [1] },
  ])
})

test('it saves by itself now and then: a TV turned off says nothing', async () => {
  const { video, saves } = await playing()
  video.position = 180_000
  await vi.advanceTimersByTimeAsync(65_000)
  expect(saves()).toMatchObject([{ position: 180_000 }])
})

test('a film past 90% is recorded once, and starts over the next time', async () => {
  const { player, video, of, saves, on, settle, last } = await playing()
  video.position = 950_000
  await vi.advanceTimersByTimeAsync(5000)
  expect(of('assistida')).toEqual([
    {
      household: 'casa-do-bruno',
      attendees: ['bruno'],
      film: 'tt1',
      viewers: [{ person: 'bruno' }],
    },
  ])
  video.position = 1_000_000
  player.heard('ended')
  await settle()
  expect(of('assistida')).toHaveLength(1)
  expect(saves().map((sample) => sample.position)).toEqual([0])
  expect(last('viewing')?.attendees).toEqual([])
  expect(on.shown().view).toBeUndefined()
})

test('a film is recorded only by a reply of the site', async () => {
  let answer: Answer = { status: 200, body: null }
  const { player, video, of, settle } = await playing({
    site: { assistida: () => answer },
  })
  video.position = 950_000
  await vi.advanceTimersByTimeAsync(5000)
  expect(of('assistida')).toHaveLength(1)
  answer = ok({ updated: 1 })
  player.heard('ended')
  await settle()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(of('assistida')).toHaveLength(2)
})

test('an episode that ends is completed and the next one comes, counted down', async () => {
  const { player, on, video, saves, of, last } = await playing(
    { site: series },
    episode,
  )
  player.heard('ended')
  expect(on.shown().view).toMatchObject({ at: 'next', seconds: 10 })
  expect(last('state')).toMatchObject({ countdown: true, hasNext: true })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(saves()[0]).toMatchObject({
    episodeId: 'tt21',
    position: 0,
    completed: true,
  })
  expect(of('assistida')).toEqual([])
  expect(video).toMatchObject({ url: 'episode-2', playing: true })
  expect(last('state')).toMatchObject({ episodeId: 'tt22', episode: 2 })
})

test('the count stops when the site by then says that the next episode is still to air', async () => {
  const waiting = (stillToAir?: string) =>
    playing(
      {
        site: {
          resolver: (body) =>
            body.navigationOnly ? ok({ stillToAir }) : series.resolver(body),
        },
      },
      episode,
    )
  const held = await waiting(second.episode)
  held.player.heard('ended')
  await vi.advanceTimersByTimeAsync(20_000)
  expect(held.on.shown().view).toEqual(
    expect.objectContaining({ at: 'next', episode: second }),
  )
  expect(held.on.shown().view).not.toHaveProperty('seconds')
  expect(held.video.url).toBe('episode-1')
  held.on.key('ok')
  await held.settle()
  expect(held.video.url).toBe('episode-2')

  const unknown = await waiting()
  unknown.player.heard('ended')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(unknown.video.url).toBe('episode-2')
})

test('the count goes on when nobody can read whether the next episode is still to air', async () => {
  const { player, video, of } = await playing(
    {
      site: {
        resolver: (body) =>
          body.navigationOnly
            ? { status: 200, body: null }
            : series.resolver(body),
      },
    },
    episode,
  )
  player.heard('ended')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(video.url).toBe('episode-2')
  expect(of('desfecho')).toContainEqual({ trouble: 'source', status: 200 })
})

test('an episode withheld at the start counts down once its day arrives', async () => {
  const waiting = (atTheEnd: (body: Body) => Answer | Promise<Answer>) =>
    playing(
      {
        site: {
          resolver: (body) =>
            body.navigationOnly
              ? atTheEnd(body)
              : ok({
                  url: `episode-${String(body.episode)}`,
                  next: 1,
                  ...(body.episode === 1 && { stillToAir: second.episode }),
                }),
        },
      },
      episode,
    )
  const aired = await waiting(() => ok({ nextEpisode: second }))
  // Paused before midnight or not, nobody asks until it ends.
  await vi.advanceTimersByTimeAsync(3_600_000)
  expect(aired.of('resolver')).toHaveLength(1)
  aired.player.heard('ended')
  await aired.settle()
  expect(aired.on.shown().view).toMatchObject({ at: 'next', seconds: 10 })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(aired.video.url).toBe('episode-2')

  const future = await waiting(() => ok({ stillToAir: second.episode }))
  future.player.heard('ended')
  await future.settle()
  expect(future.on.shown().view).toBeUndefined()
  expect(future.saves()).toMatchObject([{ position: 0, completed: true }])

  const failed = await waiting(() => ({ status: 500, body: null }))
  failed.player.heard('ended')
  await failed.settle()
  expect(failed.on.shown().view).toBeUndefined()
  expect(failed.of('desfecho')).toContainEqual({
    trouble: 'source',
    status: 500,
  })

  const slow = await waiting(async () => {
    await new Promise((resolve) => setTimeout(resolve, 9000))
    return ok({ nextEpisode: second })
  })
  slow.player.heard('ended')
  await vi.advanceTimersByTimeAsync(4000)
  expect(slow.on.shown().view).toMatchObject({ at: 'playing' })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(slow.on.shown().view).toBeUndefined()
  expect(slow.video.url).toBe('')
  expect(slow.of('desfecho')).toContainEqual({
    trouble: 'source',
    reason: 'late',
  })

  const again = await waiting(async () => {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    return ok({ nextEpisode: second })
  })
  again.player.heard('ended')
  again.on.act({ do: 'seek', position: 60_000 })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(again.on.shown().view).toMatchObject({ at: 'playing' })
  expect(again.video.url).toBe('episode-1')
})

test('the count is stopped from the phone, and a profile without it waits for OK', async () => {
  const counted = await playing({ site: series }, episode)
  counted.player.heard('ended')
  const { generation, sample } = counted.last('state')!
  await counted.hears({ type: 'cancel', generation, sample })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(counted.video.url).toBe('episode-1')

  const manual = await playing(
    { site: series, tastes: { autoplay: false } },
    episode,
  )
  manual.player.heard('ended')
  await vi.advanceTimersByTimeAsync(20_000)
  expect(manual.on.shown().view).toMatchObject({ at: 'next' })
  manual.on.key('ok')
  await manual.settle()
  expect(manual.video.url).toBe('episode-2')
})

test('a file that does not open gives way to the next one', async () => {
  const { video, of } = await playing({
    opens: (url) => (url === 'file-3' ? undefined : 'media_error'),
  })
  expect(video).toMatchObject({ url: 'file-3', playing: true })
  expect(of('resolver').map(({ from }) => from)).toEqual([0, 1, 2])
  expect(of('desfecho').map(({ played }) => played)).toEqual([
    false,
    false,
    true,
  ])
})

test('a file that stops goes on in the next one, from the same place', async () => {
  const { player, video, settle, saves, of } = await playing()
  video.position = 400_000
  player.heard({ failed: 'media_stalled' })
  await settle()
  expect(video).toMatchObject({ url: 'file-2', position: 400_000 })
  expect(saves()).toMatchObject([{ position: 400_000 }])
  // The server's log is where anyone reads why (spec #4020), once a title.
  player.heard({ failed: 'media_stalled' })
  await settle()
  expect(of('desfecho').filter((body) => 'trouble' in body)).toEqual([
    { trouble: 'file_stopped', reason: 'media_stalled' },
  ])
})

/** What was told of the kind of TV (#4028). */
const proofs = ({ of }: ReturnType<typeof tv>) =>
  of('desfecho').filter((body) => 'finished' in body)
/** Plays on to `position`, and lets the page look at it. */
async function reaches(set: ReturnType<typeof tv>, position: number) {
  set.video.position = position
  await vi.advanceTimersByTimeAsync(5000)
}
const samsung = { kind: 'samsung-lg' } as const
const fromStart = { position: 0 }

test('a film watched whole proves its kind of TV, once and with nothing else', async () => {
  const set = await playing(samsung, fromStart)
  await reaches(set, 890_000)
  expect(proofs(set)).toEqual([])
  await reaches(set, 910_000)
  await reaches(set, 960_000)
  set.player.heard('ended')
  await set.settle()
  expect(proofs(set)).toEqual([{ finished: 'samsung-lg' }])
})

test('an episode proves it too, after one that was resumed', async () => {
  const set = await playing(
    {
      ...samsung,
      site: {
        ...series,
        posicao: () => ok({ position: 0, revisions: [1] }),
      },
    },
    { ...episode, position: 700_000 },
  )
  await reaches(set, 950_000)
  set.player.heard('ended')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(proofs(set)).toEqual([])
  expect(set.video.url).toBe('episode-2')
  await reaches(set, 950_000)
  expect(proofs(set)).toEqual([{ finished: 'samsung-lg' }])
})

test('a late replacement for a silent file cannot take over the next episode', async () => {
  const pending = Promise.withResolvers<Answer>()
  const { player, video, on, settle, of } = await playing(
    {
      site: {
        resolver: (body) =>
          body.from ? pending.promise : series.resolver(body),
      },
    },
    episode,
  )
  player.heard({ failed: 'media_silent' })
  await settle()
  expect(of('resolver')).toHaveLength(2)
  on.key('next')
  await settle()
  pending.resolve(ok({ url: 'stale', next: 2 }))
  await settle()
  expect(video).toMatchObject({ url: 'episode-2', playing: true })
  expect(of('resolver')).toHaveLength(3)
})

test('a file with no sound gives way at its place, and the last one plays on', async () => {
  const { player, video, of, settle, on } = await playing()
  video.position = 300_000
  player.heard({ failed: 'media_silent' })
  await settle()
  expect(video).toMatchObject({ url: 'file-2', position: 300_000 })
  expect(of('desfecho')).toContainEqual({
    trouble: 'file_stopped',
    reason: 'media_silent',
  })
  player.heard({ failed: 'media_silent' })
  await settle()
  expect(video.url).toBe('file-3')
  video.position = 400_000
  player.heard({ failed: 'media_silent' })
  await settle()
  expect(video).toMatchObject({
    url: 'file-3',
    position: 400_000,
    playing: true,
  })
  expect(on.shown().failure).toBeUndefined()
})

test('what was resumed, jumped over or broke on the way proves nothing', async () => {
  const resumed = await playing(samsung)
  await reaches(resumed, 950_000)
  expect(proofs(resumed)).toEqual([])

  const jumped = await playing(samsung, fromStart)
  jumped.on.act({ do: 'seek', position: 800_000 })
  await reaches(jumped, 950_000)
  expect(proofs(jumped)).toEqual([])

  const broken = await playing(samsung, fromStart)
  broken.video.position = 400_000
  broken.player.heard({ failed: 'media_error' })
  await broken.settle()
  await reaches(broken, 950_000)
  expect(broken.video.url).toBe('file-2')
  expect(proofs(broken)).toEqual([])
})

test('a file that gave way before the picture is no failure, nor is an opening skipped', async () => {
  const set = await playing(
    {
      ...samsung,
      opens: (url) => (url === 'file-1' ? 'media_error' : undefined),
    },
    fromStart,
  )
  set.on.act({ do: 'seek', position: 80_000 })
  await reaches(set, 950_000)
  expect(proofs(set)).toEqual([{ finished: 'samsung-lg' }])
})

test('a TV that does not say its kind tells none', async () => {
  const set = await playing({}, fromStart)
  await reaches(set, 950_000)
  expect(proofs(set)).toEqual([])
})

test('a proof that did not reach the server is told again', async () => {
  let up = false
  const set = await playing(
    {
      ...samsung,
      site: {
        desfecho: ({ finished }) =>
          finished && !up ? null : { status: 204, body: null },
      },
    },
    fromStart,
  )
  await reaches(set, 950_000)
  up = true
  set.on.key('pause')
  await set.settle()
  set.on.key('back')
  await set.settle()
  expect(proofs(set)).toHaveLength(2)
})

test('when none opens the screen says so, and the TV is free for another title', async () => {
  const { on, last, hears, title, answered } = await playing({
    opens: () => 'media_error',
  })
  expect(on.shown()).toMatchObject({
    failure:
      'Tentamos 3 fontes deste título e nenhuma abriu nesta TV. Tente no celular ou no computador.',
    buttons: [{ label: 'Voltar' }],
  })
  expect(last('viewing')?.attendees).toEqual([])
  await hears(title)
  expect(answered()).toEqual(['opening', 'opening'])
})

const notAired = {
  message: 'Este episódio ainda não estreou · Estreia em 27 nov',
  last: {
    episode: 'tt21',
    season: 1,
    number: 1,
    code: 'T1E1',
    title: 'Chegada',
    label: 'Assistir ao último que estreou · T1E1',
  },
}
const unaired = { ...episode, episodeId: 'tt22', episode: 2 }
const search = (said: object) => ({
  resolver: (body: Body) =>
    body.episode === 1
      ? series.resolver(body)
      : { status: 404, body: { error: 'no_source', ...said } },
})

test('an Episódio that has not aired says so on the TV and on the phone, and OK starts the last one that did (#4920)', async () => {
  const { on, last, video, settle } = await playing(
    { site: search({ notAired }) },
    unaired,
  )
  expect(on.shown()).toMatchObject({
    view: { at: 'ask', asks: { message: notAired.message } },
    buttons: [{ label: notAired.last.label }, { label: 'Cancelar' }],
  })
  on.report()
  expect(last('idle')?.loading).toMatchObject({
    pick: notAired.message,
    choices: [notAired.last.label, 'Cancelar'],
  })
  on.key('ok')
  await settle()
  expect(video).toMatchObject({ url: 'episode-1', playing: true })
  expect(last('state')).toMatchObject({ episodeId: 'tt21', episode: 1 })
})

test('a confirmed title takes the place of an Episódio that has not aired (#4921)', async () => {
  const { on, hears, title, said, last, video } = await playing(
    {
      site: {
        resolver: ({ film }) =>
          film === 'tt3'
            ? { status: 200, body: { url: 'other', next: 1 } }
            : { status: 404, body: { error: 'no_source', notAired } },
      },
    },
    unaired,
  )
  expect(on.shown()).toMatchObject({ view: { at: 'ask' } })
  await hears({ ...title, film: 'tt3', controller: 'cc', replace: true })
  expect(said).toContainEqual(
    expect.objectContaining({ type: 'replaced', episodeId: 'tt22' }),
  )
  expect(video).toMatchObject({ url: 'other', playing: true })
  expect(last('state')).toMatchObject({ film: 'tt3' })
})

test('with no other to offer it only says that it has not aired', async () => {
  const { message } = notAired
  const { on } = await playing(
    { site: search({ notAired: { message } }) },
    unaired,
  )
  expect(on.shown()).toMatchObject({
    failure: message,
    buttons: [{ label: 'Voltar' }],
  })
})

/** Files with a converted version, which this TV does not open. */
const closed = {
  resolver: ({ from }: Body) =>
    Number(from) < 2
      ? ok({
          url: `file-${Number(from) + 1}`,
          next: Number(from) + 1,
          download: `D${Number(from) + 1}`,
          debridRef: 'key',
          originalAudio: ['de'],
        })
      : { status: 404, body: { error: 'no_source' } },
}
/** Plays in English or German, and changes as asked. */
function twoLanguages(start: 'en' | 'de' = 'en') {
  let at = start === 'de' ? 1 : 0
  const asked: string[][] = []
  const film: ToFilm = (_, { languages }) => {
    asked.push(languages)
    return {
      start: () => undefined,
      stop: () => undefined,
      voices: {
        names: ['Inglês', 'Alemão'],
        on: () => at,
        language: () => ['en', 'de'][at]!,
        hear: (to) => void (at = to),
      },
    }
  }
  return { film, asked }
}

test('a known dub without a track list stays out after the last conversion', async () => {
  const { video, of } = await playing({
    opens: () => 'media_error',
    film: twoLanguages().film,
    site: { ...closed, conversao: () => ok({}) },
  })
  expect(of('conversao')).toHaveLength(2)
  expect(video.playing).toBe(false)
})

test('once no file opens, the converted version of the best one plays', async () => {
  const { film, asked } = twoLanguages('de')
  const { video, of } = await playing({
    opens: () => 'media_error',
    film,
    site: { ...closed, conversao: () => ok({}) },
  })
  expect(of('resolver')).toHaveLength(3)
  expect(of('conversao')).toEqual([
    expect.objectContaining({
      household: 'casa-do-bruno',
      attendees: ['bruno'],
      film: 'tt1',
      download: 'D1',
      debridRef: 'key',
    }),
  ])
  expect(video).toMatchObject({
    url: 'converted file-1',
    playing: true,
    position: 120_000,
  })
  // In her language, and then in the other one that will do.
  expect(asked).toEqual([['de', 'en']])
})

test('a file the browser is known not to open is converted at once', async () => {
  const site = {
    resolver: () =>
      ok({ url: 'film.mkv', next: 1, download: 'D1', remux: true }),
    conversao: () => ok({}),
  }
  const { video, of } = await playing({ site, film: twoLanguages().film })
  expect(video.url).toBe('converted film.mkv')
  expect(of('resolver')).toHaveLength(1)
  expect(of('desfecho')).toHaveLength(1)
})

test('the remote changes the language, and the subtitle follows it', async () => {
  const subtitles = [
    { id: 'a', url: '/api/legendas/de.vtt', language: 'de', match: 'hash' },
  ]
  const { hears, last, video } = await playing({
    opens: () => 'media_error',
    film: twoLanguages().film,
    tastes: { preferredAudioLanguage: 'en', subtitleLanguage: 'de' },
    site: {
      ...closed,
      conversao: () => ok({}),
      legendas: () => ok({ subtitles }),
    },
  })
  expect(last('state')).toMatchObject({
    audio: [1, 2],
    audioNames: ['Inglês', 'Alemão'],
    selectedAudio: 1,
  })
  expect(video.subtitles).toBe('/api/legendas/de.vtt')
  const { generation, sample } = last('state')!
  await hears({ type: 'audio', value: 2, generation, sample })
  expect(last('state')).toMatchObject({ selectedAudio: 2 })
  expect(video.subtitles).toBe('')
})

test('with nothing converted it says whose fault it is', async () => {
  const file = { url: 'file', next: 1 }
  const once = (more: object) => ({
    opens: () => 'media_error',
    film: twoLanguages().film,
    site: {
      resolver: ({ from }: Body) =>
        from === 0
          ? ok({ ...file, ...more })
          : { status: 404, body: { error: 'no_source' } },
      conversao: () => ({ status: 502, body: {} }),
    },
  })
  const cannot = await playing(once({ converts: false }))
  expect(cannot.on.shown().failure).toMatch(
    /serviço de debrid da Casa não converte vídeos/,
  )
  expect(cannot.of('conversao')).toEqual([])
  const out = await playing(once({ download: 'D1' }))
  expect(out.on.shown().failure).toMatch(/convertida pelo Real-Debrid também/)
})

test('a Casa without debrid is told to ask for the Chave do Finder on the phone', async () => {
  const refused = (body: object) => ({
    site: { resolver: () => ({ status: 422, body }) },
  })
  const without = await playing(refused({ error: 'torrent_only' }))
  expect(without.on.shown().failure).toMatch(
    /precisa de um serviço de debrid.*No celular.*“Pedir a Chave do Finder”/,
  )
  const itsOwn = await playing(
    refused({ error: 'torrent_only', debrid: 'invalid_key' }),
  )
  expect(itsOwn.on.shown().failure).toContain('foi recusada')
})

test('who has terms to accept is sent to the phone, and the title is refused', async () => {
  const { on, answered, of } = await playing({
    casa: { playbackTerms: { pending: ['bruno'] } },
  })
  expect(answered()).toEqual(['declined'])
  expect(on.shown().failure).toContain('Termos de reprodução')
  expect(of('resolver')).toEqual([])
})

test('a TV that refuses the sound waits for OK', async () => {
  let pressed = false
  const { on, video, settle, last } = await playing({ sound: () => pressed })
  expect(on.shown()).toMatchObject({
    view: { at: 'sound' },
    buttons: [{ label: 'Começar' }],
  })
  expect(last('state')).toMatchObject({ playing: false })
  pressed = true
  on.key('ok')
  await settle()
  expect(video.playing).toBe(true)
  expect(on.shown().view?.at).toBe('playing')
})

const HERS = {
  audioLanguages: ['de', 'it'],
  onlyAudioLanguages: true,
  preferredAudioLanguage: 'de',
}
/** English and Hindi files alone, for whoever accepts them. */
const foreign = {
  resolver: ({ acceptedAudio, episode: number }: Body) =>
    (acceptedAudio as string[]).includes('en')
      ? ok({
          url: `english-${String(number)}`,
          next: 1,
          fileId: 'a',
          audio: ['en'],
          nextEpisode: number === 1 ? second : undefined,
        })
      : {
          status: 404,
          body: {
            error: 'no_source',
            asks: {
              message: 'Quer assistir em outro idioma?',
              languages: [
                { code: 'hi', label: 'Hindi' },
                { code: 'en', label: 'Inglês (original)' },
              ],
            },
          },
        },
}

test('with "Só estes" another language plays only once she says so, on the TV or on the phone, and the next episode asks again (#3940)', async () => {
  const set = await playing({ site: foreign, tastes: HERS }, episode)
  const { on, video, of, last, settle, hears, player } = set
  expect(video.url).toBe('')
  expect(on.shown()).toMatchObject({
    view: { at: 'ask', asks: { message: 'Quer assistir em outro idioma?' } },
    buttons: [
      { label: 'Hindi' },
      { label: 'Inglês (original)' },
      { label: 'Cancelar' },
    ],
  })
  expect(last('idle')?.loading?.choices).toEqual([
    'Hindi',
    'Inglês (original)',
    'Cancelar',
  ])
  expect(of('resolver')[0]).toMatchObject({ acceptedAudio: ['de', 'it'] })
  on.key('playpause')
  on.key('right')
  on.key('ok')
  await settle()
  expect(video).toMatchObject({ url: 'english-1', position: 120_000 })
  expect(of('resolver').at(-1)).toMatchObject({
    acceptedAudio: ['en', 'de', 'it'],
  })
  player.heard('ended')
  await vi.advanceTimersByTimeAsync(11_000)
  expect(on.shown().view?.at).toBe('ask')
  await hears({ type: 'choose', value: 'Russo' })
  expect(on.shown().view?.at).toBe('ask')
  await hears({ type: 'choose', value: 'Inglês (original)' })
  expect(video.url).toBe('english-2')
})

test('with "Só estes" a file of several languages plays only converted, in hers, and a tried file is not asked for again', async () => {
  const files = [
    { url: 'dual', next: 5, fileId: 'a', audio: ['hi', 'de'] },
    { url: 'italian', next: 2, fileId: 'b', audio: ['it'] },
  ]
  const { video, of } = await playing({
    tastes: HERS,
    site: {
      resolver: ({ failedFiles }) =>
        ok(files[(failedFiles as string[]).length]!),
    },
  })
  expect(video.url).toBe('italian')
  expect(of('resolver').at(-1)).toMatchObject({ failedFiles: ['a'] })
})

const question = {
  message: 'Quer assistir em outro idioma?',
  languages: [{ code: 'en', label: 'Inglês' }],
}

test('with "Só estes" it asks also when the debrid blocked all of hers (#3940)', async () => {
  const { on } = await playing({
    tastes: HERS,
    site: {
      resolver: () => ({
        status: 451,
        body: { error: 'file_restricted', asks: question },
      }),
    },
  })
  expect(on.shown()).toMatchObject({ view: { at: 'ask', asks: question } })
})

test('with "Só estes" it asks after a last file that was only slow, and requests nothing until she answers', async () => {
  const site = {
    resolver: ({ acceptedAudio }: Body) =>
      (acceptedAudio as string[]).includes('en')
        ? ok({ url: 'english', next: 2, fileId: 'b', audio: ['en'] })
        : { status: 404, body: SLOW_LAST_FILE },
  }
  const tastes = { ...HERS, audioLanguages: ['pt-BR'] }
  const declined = await playing({ site, tastes })
  expect(declined.on.shown()).toMatchObject({
    view: { at: 'ask', asks: SLOW_LAST_FILE.asks },
    buttons: [{ label: 'Inglês' }, { label: 'Cancelar' }],
  })
  await vi.advanceTimersByTimeAsync(60_000)
  expect(declined.of('resolver')).toHaveLength(1)
  // It never gets the answer in steps, whose `advance` names a slow file.
  expect(declined.of('resolver')[0]).not.toHaveProperty('step')
  declined.on.key('back')
  await declined.settle()
  expect(declined.of('resolver')).toHaveLength(1)
  expect(declined.video.url).toBe('')

  const accepted = await playing({ site, tastes })
  await accepted.hears({ type: 'choose', value: 'Inglês' })
  expect(accepted.of('resolver').at(-1)).toMatchObject({
    acceptedAudio: ['en', 'pt-BR'],
  })
  expect(accepted.video.url).toBe('english')
})

test('with "Só estes" it asks once it stops trying hers, and says why without it (#3940)', async () => {
  const site = {
    resolver: ({ failedFiles, from, askOnly }: Body) => {
      if (askOnly)
        return { status: 404, body: { error: 'no_source', asks: question } }
      const at = (failedFiles as string[] | undefined)?.length ?? Number(from)
      return ok({
        url: `file-${at}`,
        next: at + 1,
        fileId: `f${at}`,
        audio: ['de'],
      })
    },
  }
  const opens = () => 'media_error'
  const { on, of } = await playing({ tastes: HERS, site, opens })
  expect(on.shown()).toMatchObject({ view: { at: 'ask', asks: question } })
  const asked = of('resolver')
  expect(asked).toHaveLength(9)
  expect(asked.at(-1)).toMatchObject({ askOnly: true })
  expect(asked.at(-1)!.failedFiles).toHaveLength(8)

  const any = await playing({ site, opens })
  expect(any.of('resolver')).toHaveLength(8)
  expect(any.on.shown().failure).toMatch(/^Tentamos 8 fontes/)
})

test('with "Só estes" it asks once the converter gives nothing (#3940)', async () => {
  const { on, of } = await playing({
    tastes: HERS,
    site: {
      resolver: ({ failedFiles, askOnly }) => {
        if (askOnly)
          return { status: 404, body: { error: 'no_source', asks: question } }
        const at = (failedFiles as string[]).length
        return ok({
          url: `file-${at}`,
          next: at + 1,
          fileId: `f${at}`,
          download: `D${at}`,
          remux: true,
          audio: ['de'],
        })
      },
      conversao: () => ({ status: 502, body: null }),
    },
  })
  expect(of('conversao')).toHaveLength(3)
  expect(on.shown()).toMatchObject({ view: { at: 'ask', asks: question } })
})

test('without "Só estes" the server is told of no limit', async () => {
  const { of } = await playing()
  expect(of('resolver')[0]?.acceptedAudio).toBeUndefined()
})

test('the paired remote can turn off an external fallback and retry the private track', async () => {
  const subtitles = [
    { id: 'a', language: 'pt-BR', url: 'a.vtt', match: 'hash' },
    { id: 'b', language: 'pt-BR', url: 'b.vtt', match: 'imdb' },
    { id: 'c', language: 'de', url: 'c.vtt', match: 'hash' },
  ]
  const { player, opened, hears, title, last, video } = tv({
    tastes: { onlySubtitleLanguages: true },
    site: { legendas: () => ok({ subtitles }) },
  })
  let available = false
  player.subtitles = (url, applied) => {
    if (url === 'a.vtt' && !available) return applied?.(false)
    video.subtitles = url ?? ''
    applied?.(true)
  }
  await opened()
  await hears(title)
  expect(video.subtitles).toBe('b.vtt')
  expect(last('state')).toMatchObject({
    subtitles: [1, 2],
    selectedSubtitles: 2,
  })
  const select = (value: number) => {
    const { generation, sample } = last('state')!
    return hears({ type: 'subtitles', value, generation, sample })
  }
  await select(1)
  expect(last('state')).toMatchObject({ selectedSubtitles: 2 })
  await select(0)
  expect(video.subtitles).toBe('')
  expect(last('state')).toMatchObject({ selectedSubtitles: 0 })
  available = true
  await select(1)
  expect(video.subtitles).toBe('a.vtt')
  expect(last('state')).toMatchObject({ selectedSubtitles: 1 })
})

test('a paired TV reports a subtitle load failure without the track address', async () => {
  const { player, opened, hears, title, of } = tv({
    site: {
      legendas: () =>
        ok({
          subtitles: [
            { id: 'a', language: 'pt-BR', url: 'a.vtt', match: 'hash' },
          ],
        }),
    },
  })
  player.subtitles = (url, applied) => applied?.(!url)
  await opened()
  await hears(title)
  expect(of('desfecho')).toContainEqual({
    trouble: 'subtitle',
    reason: 'media_error',
  })
})

test('inline subtitles follow the playing source and missing dialogue leaves audio playing', async () => {
  const { video, of } = await playing({
    site: {
      resolver: () =>
        ok({
          url: 'file',
          next: 2,
          audio: ['en'],
          sourceDetails: [
            { next: 1, inline: 'other' },
            { next: 2, inline: 'selected' },
          ],
        }),
    },
  })
  expect(of('legendas')).toContainEqual(
    expect.objectContaining({ inline: 'selected' }),
  )
  expect(video.playing).toBe(true)
  expect(video.subtitles).toBe('')
})

test('the subtitle follows the profile: none for a film heard in its language', async () => {
  const subtitles = [
    { id: 'a', url: '/api/legendas/en.vtt', language: 'en', match: 'hash' },
    { id: 'b', url: '/api/legendas/pt.vtt', language: 'pt-BR', match: 'imdb' },
  ]
  const heard = (audio: string[]) => ({
    site: {
      legendas: () => ok({ subtitles }),
      resolver: () => ok({ url: 'file', next: 1, audio }),
    },
  })
  const foreign = await playing(heard(['en']))
  expect(foreign.video.subtitles).toBe('/api/legendas/pt.vtt')
  const dubbed = await playing(heard(['pt-BR']))
  expect(dubbed.video.subtitles).toBe('')
})

test('what the phone gives up closes, and what it only leaves goes on', async () => {
  const { hears, video } = await playing()
  await hears({
    type: 'remotes',
    remotes: [{ id: 'bb', name: 'bb', connected: false }],
  })
  expect(video.playing).toBe(true)
  await hears({ type: 'left', controller: 'bb' })
  expect(video.url).toBe('')
})

test.each([
  ['Tizen', { ok: 13, left: 37, back: 10009, play: 415, playpause: 10252 }],
  ['webOS', { ok: 13, right: 39, back: 461, pause: 19, forward: 417 }],
  ['Silk', { ok: 13, up: 38, back: 27, playpause: 179, rewind: 227 }],
])('the keys of %s', (_, keys) => {
  for (const [meant, keyCode] of Object.entries(keys))
    expect(tvKey({ key: 'Unidentified', keyCode })).toBe(meant)
})

/** A debrid that downloads the file until it was asked `times` times; `look` is
 * what it says meanwhile. */
const preparing = (times: number, look: object = {}) => {
  let asked = 0
  return () =>
    (asked += 1) > times
      ? ok({ url: 'file', next: 1 })
      : { status: 409, body: { error: 'preparing', fileId: 'de', ...look } }
}
const WAITS = { at: 'loading', preparing: 'film' }

test('a file the debrid downloads is waited for as long as it takes, and then plays by itself (#4174, #4669)', async () => {
  const { on, video, of } = await playing({ site: { resolver: preparing(90) } })
  expect(on.shown().view).toMatchObject(WAITS)
  await vi.advanceTimersByTimeAsync(890_000)
  expect(on.shown().view).toMatchObject(WAITS)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(video).toMatchObject({ url: 'file', playing: true })
  const asked = of('resolver')
  expect(asked).toHaveLength(91)
  // Her press covers that one file, by its id once it is known, and no wait leaves
  // it out.
  expect(asked[0]).toMatchObject({ pressed: true, waits: true })
  for (const body of asked.slice(1))
    expect(body).toMatchObject({ from: 0, failedFiles: [], pressed: 'de' })
})

test('Back stops the wait', async () => {
  const { on, of } = await playing({ site: { resolver: preparing(Infinity) } })
  on.key('back')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(of('resolver')).toHaveLength(1)
})

/** The buttons of the TV, which are the choices on a phone and in the Cast sender. */
const labels = (on: { shown: () => { buttons: { label: string }[] } }) =>
  on.shown().buttons.map(({ label }) => label)

test.each([
  ['Tentar novamente', { failedFiles: [], pressed: true }],
  ['Próxima fonte', { failedFiles: ['de'], pressed: true }],
])(
  'when nobody can tell how the download goes she chooses, and "%s" does what it says',
  async (label, asks) => {
    let unknown = true
    const { on, video, of } = await playing({
      site: {
        resolver: () =>
          unknown
            ? {
                status: 409,
                body: { error: 'preparing', fileId: 'de', unknown: true },
              }
            : ok({ url: 'file', next: 1 }),
      },
    })
    expect(on.shown().view).toMatchObject({
      at: 'ask',
      asks: { message: 'O serviço de debrid não diz como está o arquivo.' },
    })
    expect(labels(on)).toEqual([
      'Tentar novamente',
      'Próxima fonte',
      'Cancelar',
    ])
    // Nothing goes on until she says so.
    await vi.advanceTimersByTimeAsync(600_000)
    expect(of('resolver')).toHaveLength(1)
    unknown = false
    on.shown()
      .buttons.find((button) => button.label === label)!
      .press()
    await vi.advanceTimersByTimeAsync(0)
    expect(of('resolver')).toHaveLength(2)
    expect(of('resolver')[1]).toMatchObject(asks)
    expect(video).toMatchObject({ url: 'file', playing: true })
  },
)

test('looks that get no answer are a wait too, for 2 minutes, and then she chooses', async () => {
  let asked = 0
  const { on, of } = await playing({
    site: {
      resolver: () =>
        asked++
          ? null
          : { status: 409, body: { error: 'preparing', fileId: 'de' } },
    },
  })
  await vi.advanceTimersByTimeAsync(110_000)
  expect(on.shown().view).toMatchObject(WAITS)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(on.shown().view).toMatchObject({ at: 'ask' })
  expect(of('resolver')).toHaveLength(13)
})

/** What a TV's page waits for a request before it is lost. */
const ANSWER_MS = 90_000
/** The debrid downloads the file, and then no look gets an answer until `ends`. */
const silence = (ends = Infinity) => {
  let asked = 0
  const late = () =>
    new Promise<null>((resolve) => setTimeout(resolve, ANSWER_MS, null))
  return () => {
    const at = asked++
    if (at >= ends) return ok({ url: 'file', next: 1 })
    return at
      ? late()
      : { status: 409, body: { error: 'preparing', fileId: 'de' } }
  }
}

test('looks that take all of their time have her asked once 2 minutes went by with no answer', async () => {
  const { on, of } = await playing({ site: { resolver: silence() } })
  // The first two of them, each 10 s after what came before.
  await vi.advanceTimersByTimeAsync(2 * (10_000 + ANSWER_MS) - 1000)
  expect(on.shown().view).toMatchObject(WAITS)
  await vi.advanceTimersByTimeAsync(1000)
  expect(on.shown().view).toMatchObject({ at: 'ask' })
  expect(of('resolver')).toHaveLength(3)
  await vi.advanceTimersByTimeAsync(30 * 60_000)
  expect(of('resolver')).toHaveLength(3)
  // "Tentar novamente" has the same from her press.
  on.shown().buttons[0]!.press()
  await vi.advanceTimersByTimeAsync(ANSWER_MS + 10_000 + ANSWER_MS - 1000)
  expect(on.shown().view).toMatchObject(WAITS)
  await vi.advanceTimersByTimeAsync(1000)
  expect(on.shown().view).toMatchObject({ at: 'ask' })
  expect(of('resolver')).toHaveLength(5)
})

test('Back during a look ends the wait: nothing starts by what comes of it', async () => {
  const { on, of, video } = await playing({ site: { resolver: silence(2) } })
  await vi.advanceTimersByTimeAsync(20_000)
  expect(of('resolver')).toHaveLength(2)
  on.key('back')
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(of('resolver')).toHaveLength(2)
  expect(video.url).toBe('')
})

test('the TV skips a cinema recording and resumes on the next automatic file', async () => {
  const { video, of } = await playing({
    site: {
      resolver: ({ from }) =>
        ok({
          url: from ? 'direct' : 'cam',
          next: from ? 2 : 1,
          sourceDetails: [{ next: 1, camera: true }, { next: 2 }],
        }),
    },
  })
  expect(video).toMatchObject({
    url: 'direct',
    playing: true,
    position: 120_000,
  })
  expect(of('desfecho')).toHaveLength(1)
})

const cam = (next: number) => ({
  next,
  fileId: String(next).repeat(64),
  resolution: 1080,
  camera: true,
})
/** A title of recordings alone: the server opens one only for her pick. */
const recorded = {
  resolver: ({ manual, from, handPicked, episode: number }: Body) =>
    manual || handPicked
      ? ok({
          ...cam(manual ? Number(from) + 1 : 2),
          url: manual ? `cam-${Number(from) + 1}` : 'cam-again',
          sourceDetails: [cam(1), cam(2)],
          nextEpisode: number === 1 ? second : undefined,
        })
      : {
          status: 404,
          body: {
            error: 'no_source',
            cameraOnly: true,
            sourceDetails: [cam(1), cam(2)],
          },
        },
}
const RECORDINGS = [
  'Fonte 1 · 1080p · gravação de cinema',
  'Fonte 2 · 1080p · gravação de cinema',
]

test('a title of cinema recordings alone plays only the one she picks, on the TV or from the phone, and the next episode asks again (#4331)', async () => {
  const set = await playing({ site: recorded }, episode)
  const { on, video, last, hears, player } = set
  expect(video.url).toBe('')
  expect(on.shown()).toMatchObject({
    view: {
      at: 'ask',
      asks: {
        message:
          'Só achamos gravação de cinema deste episódio, com imagem e som piores. Ela só toca se você escolher.',
      },
    },
    buttons: [...RECORDINGS, 'Cancelar'].map((label) => ({ label })),
  })
  expect(last('idle')?.loading?.choices).toEqual([...RECORDINGS, 'Cancelar'])
  await hears({ type: 'choose', value: RECORDINGS[1]! })
  expect(video).toMatchObject({ url: 'cam-2', position: 120_000 })
  expect(on.shown().view).toMatchObject({ at: 'playing', camera: true })
  player.heard('ended')
  await vi.advanceTimersByTimeAsync(11_000)
  expect(on.shown().view?.at).toBe('ask')
})

test('a recording she picked plays again in the same page, and one that does not open leaves the others (#4331)', async () => {
  const opens = (url: string) => (url === 'cam-1' ? 'media_error' : undefined)
  const set = await playing({ site: recorded, opens })
  const { on, video, hears, settle } = set
  await hears({ type: 'choose', value: RECORDINGS[0]! })
  expect(on.shown()).toMatchObject({
    view: {
      at: 'ask',
      asks: { message: expect.stringMatching(/^Tentamos 1/) },
    },
    buttons: [{ label: RECORDINGS[1] }, { label: 'Cancelar' }],
  })
  on.key('ok')
  await settle()
  expect(video.url).toBe('cam-2')
  on.key('back')
  await settle()
  await hears(set.title)
  expect(video.url).toBe('cam-again')
})

/** The recordings, with `refused` in place of what she picks. */
const refusing = (refused: (time: number) => Answer | undefined) => {
  let time = 0
  return {
    resolver: (body: Body) => {
      const said = body.manual ? refused(++time) : undefined
      return said === undefined ? recorded.resolver(body) : said
    },
  }
}
const PREPARING = { status: 409, body: { error: 'preparing' } }

test.each<[string, Answer, number]>([
  ['being prepared', PREPARING, 20_000],
  ['with no answer', null, 7000],
  ['while the Finder is busy', { status: 503, body: {} }, 7000],
])('a recording %s keeps its turn and then plays', async (_, no, takes) => {
  const site = refusing((time) => (time < 3 ? no : undefined))
  const { on, video, hears } = await playing({ site })
  await hears({ type: 'choose', value: RECORDINGS[0]! })
  expect(on.shown().view).toMatchObject({
    at: 'loading',
    preparing: no === PREPARING ? 'film' : undefined,
  })
  await vi.advanceTimersByTimeAsync(takes)
  expect(video).toMatchObject({ url: 'cam-1', playing: true })
})

test('a recording still identified after two minutes keeps its turn', async () => {
  const ongoing = { status: 409, body: { error: 'preparing', fileId: 'cam-1' } }
  const site = refusing((time) => (time < 15 ? ongoing : undefined))
  const { on, video, hears } = await playing({ site })
  await hears({ type: 'choose', value: RECORDINGS[0]! })
  await vi.advanceTimersByTimeAsync(130_000)
  expect(on.shown().view).toMatchObject({ at: 'loading', preparing: 'film' })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(video).toMatchObject({ url: 'cam-1', playing: true })
})

test.each<[string, Answer, RegExp]>([
  ['never ready', PREPARING, /^A Fonte 1 ainda está sendo preparada/],
  ['never answered', null, /^A Fonte 1 não respondeu/],
  [
    'of a debrid that is down',
    { status: 503, body: { error: 'provider_unavailable' } },
    /^A Fonte 1 não respondeu/,
  ],
])('a recording %s may be picked again', async (_, no, message) => {
  let back = false
  const site = refusing(() => (back ? undefined : no))
  const { on, video, hears, of } = await playing({ site })
  await hears({ type: 'choose', value: RECORDINGS[0]! })
  await vi.advanceTimersByTimeAsync(130_000)
  expect(on.shown()).toMatchObject({
    view: { at: 'ask', asks: { message: expect.stringMatching(message) } },
    buttons: [...RECORDINGS, 'Cancelar'].map((label) => ({ label })),
  })
  expect(of('resolver').length).toBeLessThan(16)
  back = true
  await hears({ type: 'choose', value: RECORDINGS[0]! })
  expect(video.url).toBe('cam-1')
})

test('Back stops the wait for a recording, and a final refusal drops its button', async () => {
  const waiting = await playing({ site: refusing(() => PREPARING) })
  await waiting.hears({ type: 'choose', value: RECORDINGS[0]! })
  const asked = waiting.of('resolver').length
  waiting.on.key('back')
  await vi.advanceTimersByTimeAsync(60_000)
  expect(waiting.of('resolver')).toHaveLength(asked)

  const no = { status: 451, body: { error: 'file_restricted' } }
  const refused = await playing({ site: refusing(() => no) })
  await refused.hears({ type: 'choose', value: RECORDINGS[0]! })
  expect(refused.on.shown().buttons).toMatchObject([
    { label: RECORDINGS[1] },
    { label: 'Cancelar' },
  ])
})

test('a clean copy that plays makes the page forget the recording she picked', async () => {
  let clean = false
  const { on, video, hears, title, settle, of } = await playing({
    site: {
      resolver: (body) =>
        clean
          ? ok({ url: 'clean', next: 1, fileId: 'f'.repeat(64) })
          : recorded.resolver(body),
    },
  })
  await hears({ type: 'choose', value: RECORDINGS[1]! })
  expect(video.url).toBe('cam-2')
  clean = true
  // The recording is gone by the next time, and a clean one came.
  const again = async () => {
    on.key('back')
    await settle()
    await hears(title)
    expect(video.url).toBe('clean')
    return of('resolver').at(-1)
  }
  expect(await again()).toMatchObject({ pickedFile: true, handPicked: true })
  expect(await again()).not.toHaveProperty('pickedFile')
})

test('a late play cannot undo a pause and the last seek wins across reconnect', async () => {
  const { on, video, player, opened, saves, settle, last } = await playing()
  on.key('pause')
  const late = Promise.withResolvers<void>()
  const play = player.play
  player.play = async () => {
    await late.promise
    return play()
  }
  on.key('play')
  on.act({ do: 'seek', position: 125_000 })
  on.act({ do: 'seek', position: 135_000 })
  on.key('pause')
  late.resolve()
  await settle()
  expect(video.playing).toBe(false)
  player.heard('seeked')
  video.position = 125_000
  player.heard('seeked')
  await opened()
  on.report()
  expect(video.position).toBe(135_000)
  expect(last('state')).toMatchObject({ position: 135_000, playing: false })
  expect(saves().map((body) => body.position)).toEqual([120_000, 135_000])
})

test('an overdue play cannot dismiss the next episode countdown', async () => {
  const { on, player, settle, saves } = await playing({ site: series }, episode)
  on.key('pause')
  const late = Promise.withResolvers<boolean>()
  player.play = () => late.promise
  on.key('play')
  player.heard('ended')
  late.resolve(true)
  await settle()
  expect(on.shown().view).toMatchObject({ at: 'next', seconds: 10 })
  expect(saves().filter((sample) => sample.completed)).toHaveLength(1)
})

test('the TV browser resumes past an unsupported file without opening it or converting it', async () => {
  const opened: string[] = []
  const { video, player, settle, of } = await playing({
    opens: (url) => {
      opened.push(url)
      return undefined
    },
    site: {
      resolver: ({ from }) =>
        ok({
          url: 'file-' + (Number(from) + 1),
          next: Number(from) + 1,
          download: 'fixture',
          sourceDetails: [
            { next: 1 },
            { next: 2, unplayable: true },
            { next: 3 },
          ],
        }),
    },
  })
  expect(of('resolver')[0]).toMatchObject({
    capabilities: { skipUnplayable: true, convertLinks: true },
  })
  video.position = 400_000
  player.heard({ failed: 'media_error' })
  await settle()
  expect(video).toMatchObject({ url: 'file-3', position: 400_000 })
  expect(of('conversao')).toEqual([])
  expect(opened).toEqual(['file-1', 'file-3'])
})

// Qualidade is of the Chromecast and of the app (#4669).
test('the page of a TV offers no quality, and one that a remote sends changes nothing', async () => {
  const { hears, last, of, video } = await playing({
    site: {
      resolver: ({ from }) =>
        ok({
          url: `file-${Number(from) + 1}`,
          next: Number(from) + 1,
          sourceDetails: [1080, 720].map((resolution, index) => ({
            next: index + 1,
            resolution,
          })),
        }),
    },
  })
  const state = last('state')!
  expect(state).not.toHaveProperty('qualities')
  await hears({ ...state, type: 'quality', value: 720 } as TvReply)
  expect(video).toMatchObject({ url: 'file-1', playing: true })
  expect(of('resolver')).toHaveLength(1)
})

test('the TV that changed a subtitle says how to undo it, and its remote does (#5462)', async () => {
  const at = (letter: string) => `/api/legendas/${letter.repeat(32)}.vtt`
  let answer: object = {
    answer: 'another',
    subtitle: 'b'.repeat(32),
    url: at('d'),
    sure: true,
  }
  const viewing = async () => {
    const set = tv({
      tastes: { subtitleAutosync: true },
      site: {
        resolver: () => ok({ url: 'file-1', next: 1, fileLines: 'opened' }),
        legendas: ({ alignment }) =>
          ok(
            alignment
              ? 'others' in (alignment as object)
                ? answer
                : { answer: 'unsure', why: 'no clear fit' }
              : {
                  subtitles: ['a', 'b'].map((id) => ({
                    id,
                    url: at(id),
                    language: 'pt-BR',
                    match: 'imdb',
                  })),
                },
          ),
      },
    })
    set.player.subtitles = (url = '', applied) => {
      set.video.subtitles = url
      applied(true)
    }
    await set.opened()
    await set.hears(set.title)
    await set.settle()
    for (let i = 0; i < 25; i++) {
      set.video.position += 5000
      await vi.advanceTimersByTimeAsync(5000)
    }
    return set
  }
  const { on, video, settle } = await viewing()
  expect(video).toMatchObject({ subtitles: at('d'), playing: true })
  expect(on.shown()).toMatchObject({
    view: {
      pick: 'A legenda estava fora de tempo e foi trocada por outra. Para desfazer, aperte a seta para baixo.',
    },
  })
  on.key('down')
  await settle()
  expect(video).toMatchObject({ subtitles: at('a'), playing: true })
  expect(on.shown()).toMatchObject({
    view: { pick: 'Legenda anterior de volta' },
  })
  // This page has no control of the delay to send her to.
  answer = { answer: 'none' }
  const other = await viewing()
  expect(other.video.subtitles).toBe(at('a'))
  expect(other.on.shown()).toMatchObject({
    view: { pick: 'Ainda não deu para acertar o tempo da legenda.' },
  })
})

test('the TV that corrected a subtitle says how to undo it, and its remote does (#5449)', async () => {
  const own = `/api/legendas/${'a'.repeat(32)}.vtt`
  const fitted = `/api/legendas/${'f'.repeat(32)}.vtt`
  const set = tv({
    tastes: { subtitleAutosync: true },
    site: {
      resolver: () => ok({ url: 'file-1', next: 1, fileLines: 'opened' }),
      legendas: ({ alignment }) =>
        ok(
          alignment
            ? { answer: 'fitted', url: fitted }
            : {
                subtitles: [
                  { id: 'a', url: own, language: 'pt-BR', match: 'imdb' },
                ],
              },
        ),
    },
  })
  const { on, video, player, settle } = set
  player.subtitles = (url = '', applied) => {
    video.subtitles = url
    applied(true)
  }
  await set.opened()
  await set.hears(set.title)
  await settle()
  expect(video).toMatchObject({ subtitles: fitted, playing: true })
  expect(on.shown()).toMatchObject({
    view: {
      pick: 'Legenda sincronizada automaticamente. Para desfazer, aperte a seta para baixo.',
    },
  })
  on.key('down')
  await settle()
  expect(video).toMatchObject({ subtitles: own, playing: true })
  // Off the screen, the key does what it always did.
  await vi.advanceTimersByTimeAsync(7000)
  expect(on.shown().view).not.toHaveProperty('pick')
  on.key('down')
  await settle()
  expect(video.subtitles).toBe(own)
})

test('delivery receipts follow the stopped file and its replacement through completion', async () => {
  const { player, of, settle } = await playing({
    site: {
      resolver: ({ from }) =>
        ok({
          url: 'file-' + String(from),
          next: Number(from) + 1,
          deliveryAttempt: String(from).repeat(32),
        }),
    },
  })
  player.heard({ failed: 'media_stalled' })
  await settle()
  player.heard('ended')
  await settle()
  expect(of('desfecho').filter((body) => body.deliveryAttempt)).toEqual([
    {
      deliveryAttempt: '0'.repeat(32),
      deliveryPath: 'direct',
      deliveryResult: 'stalled',
    },
    {
      deliveryAttempt: '1'.repeat(32),
      deliveryPath: 'direct',
      deliveryResult: 'completed',
    },
  ])
})
