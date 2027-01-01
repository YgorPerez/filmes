// @vitest-environment happy-dom
import { playbackClock } from '../../../test/playback-clock'
// What the page of a TV draws, hears from its keys and asks of the browser's
// player (#4025).
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { filmingVideo } from '../filming-video.fixture'
import { followKeys } from './keys'
import { pairing, screenAwake } from './pairing'
import { VideoPlayer } from './player'
import { dressLine, screens } from './screens'
import { tvSite, type Casa } from './site'
import { diagnostics, tvProfile } from './diagnostics'
import {
  forgetTvCodes,
  latestCode,
  playbackCodes,
} from '@filmes/finder/playback-code'
import type { Shown } from './stage'

beforeEach(() => {
  document.body.innerHTML = '<main id="tv"></main>'
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const playing = { playing: true, position: 0, duration: 0, buffering: false }
/** The words on the screen, by block, with these on. */
function drawn(shown: Partial<Shown>) {
  const root = document.getElementById('tv')!
  screens(root).stage({
    bar: false,
    buttons: [],
    at: 0,
    row: 1,
    ...shown,
  })
  return Array.from(root.children, (each) => each.textContent)
}

test('a static panel can be shown again after the screen changes', () => {
  document.body.insertAdjacentHTML(
    'beforeend',
    '<template id="offline"><h1>Offline</h1><p>Retry</p></template>',
  )
  const root = document.getElementById('tv')!
  const show = screens(root)
  show.trouble('offline')
  show.trouble('offline')
  expect(root.querySelector('h1')?.textContent).toBe('Offline')
  expect(root.querySelector('p')?.textContent).toBe('Retry')
})

test('the screen dims while the site gives no code, and stays on through its failures once one shows', async () => {
  document.body.insertAdjacentHTML(
    'beforeend',
    '<template id="service"><h1>Service</h1></template><template id="pairing"></template>',
  )
  let locks = 0
  const lock = {
    release: async () => void (locks -= 1),
  } as WakeLockSentinel
  vi.stubGlobal('navigator', {
    wakeLock: {
      request: async () => {
        locks += 1
        return lock
      },
    },
  })
  onTestFinished(() => void vi.unstubAllGlobals())
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const gateway = () => new Response('<h1>Bad gateway</h1>', { status: 502 })
  const code = {
    code: 'ABCDEFGH',
    pollToken: 'poll',
    qrSvg: '<svg/>',
    expiresIn: 600,
    interval: 5,
  }
  const replies = [
    gateway,
    () => Response.json(code),
    gateway,
    () => Response.json({ error: 'unavailable' }, { status: 503 }),
    () => Promise.reject(new TypeError('no connection')),
    () => Response.json({ error: 'expired' }, { status: 410 }),
  ]
  const show = screens(document.getElementById('tv')!)
  const waits: [string, number][] = []
  const end = await pairing(
    tvSite(async () => replies.shift()!()),
    { code: show.pairing, trouble: show.trouble, awake: screenAwake() },
    async () => {
      await Promise.resolve()
      waits.push([document.querySelector('#tv h1')!.textContent, locks])
    },
  )
  const shown = ['Conecte esta TV à sua Casa', 1]
  expect(waits).toEqual([['Service', 0], shown, shown, shown, shown])
  expect(end).toBe('expired')
  await vi.waitFor(() => expect(locks).toBe(0))
})

test('each view says what is going on', () => {
  expect(drawn({ view: { at: 'loading', tried: 0, playing } })).toEqual([
    'Abrindo o título…',
    'Procurando um arquivo que esta TV abra…',
  ])
  expect(
    drawn({ view: { at: 'loading', name: 'Sal', tried: 2, playing } }),
  ).toEqual(['Sal', 'Tentando outro arquivo · 3ª tentativa'])
  expect(
    drawn({ view: { at: 'loading', tried: 1, camera: true, playing } })[1],
  ).toMatch(/^Gravação de cinema/)
  expect(
    drawn({
      view: { at: 'loading', tried: 0, preparing: 'episode', playing },
    })[1],
  ).toBe(
    'O serviço de debrid está preparando o arquivo. O episódio começa sozinho quando ele estiver pronto.',
  )
  expect(drawn({ view: { at: 'sound', playing } })[0]).toBe(
    'Aperte OK para começar',
  )
  const episode = { episode: 'a', code: 'T1E2', title: 'A volta' }
  expect(drawn({ view: { at: 'next', episode, seconds: 7, playing } })).toEqual(
    ['Próximo episódio', 'T1E2 · A volta', 'Começa em 7 s'],
  )
  expect(drawn({ view: { at: 'next', episode, playing } })).toHaveLength(2)
  expect(drawn({ failure: 'Porque não.' })).toEqual([
    'Este título não abriu',
    'Porque não.',
  ])
})

test('the receiver speaks the Brazilian seal once without another focus target', () => {
  drawn({ view: { at: 'playing', playing }, rating: 'L' })
  expect(document.querySelector('[role=status]')?.textContent).toContain(
    'Classificação indicativa: Livre',
  )
  expect(document.querySelector('button, [tabindex]')).toBeNull()
})

test('the film is alone on the screen, but for its bar', () => {
  const view = {
    at: 'playing',
    name: 'Sal',
    playing: { ...playing, position: 65_000, duration: 130_000 },
  } as const
  expect(drawn({ view })).toEqual([])
  expect(document.body.className).toBe('film')
  drawn({ view, bar: true })
  const times = Array.from(
    document.querySelectorAll('.times span'),
    (each) => each.textContent,
  )
  expect(times).toEqual(['1:05', '', '2:10'])
  expect(document.querySelector<HTMLElement>('.done')!.style.width).toBe('50%')
  drawn({
    view: { ...view, playing: { ...playing, playing: false } },
    bar: true,
  })
  expect(document.querySelector('.times')!.textContent).toBe('0:00Pausado')
})

test('a question has its buttons, with the arrows on one of them', () => {
  const press = vi.fn<() => void>()
  const buttons = ['1', '2', '3'].map((label) => ({ label, press }))
  const question = { name: 'Ana', replaces: true, typed: 2 }
  const words = drawn({
    question: { ...question, trouble: 'Confira o PIN.' },
    buttons,
    at: 1,
    row: 3,
  })
  expect(words[0]).toBe('PIN de Ana')
  expect(words[1]).toContain('O título de agora para.')
  expect(document.querySelectorAll('.dots .typed')).toHaveLength(2)
  expect(document.querySelector('[role=alert]')!.textContent).toBe(
    'Confira o PIN.',
  )
  expect(document.activeElement!.textContent).toBe('2')
  document.querySelectorAll('button')[2]!.click()
  expect(press).toHaveBeenCalledOnce()
})

test('the question of another language is said once, and not again as the arrows go (#3940)', () => {
  const press = vi.fn<() => void>()
  const asks = { message: 'Quer assistir em outro idioma?', languages: [] }
  const shown = {
    view: { at: 'ask', asks, playing },
    row: 3,
  } as const
  const buttons = ['Inglês', 'Cancelar'].map((label) => ({ label, press }))
  drawn({ ...shown, buttons })
  const said = document.querySelector('[role=alert]')
  expect(said!.textContent).toBe('Quer assistir em outro idioma?')
  const other = vi.fn<() => void>()
  drawn({
    ...shown,
    buttons: buttons.map((each) => ({ ...each, press: other })),
    at: 1,
  })
  expect(document.querySelector('[role=alert]')).toBe(said)
  expect(document.activeElement!.textContent).toBe('Cancelar')
  document.querySelector('button')!.click()
  expect(other).toHaveBeenCalledOnce()
  expect(press).not.toHaveBeenCalled()
})

test('the keys go to what is on, and the rest stay with the browser', () => {
  const heard: string[] = []
  let on = true
  const video = document.createElement('video')
  const keys = followKeys(video)
  keys.to({
    key: (key) => {
      if (on) heard.push(key)
      return on
    },
    digit: (value) => void heard.push(value),
    busy: () => on,
    keep: () => void heard.push('keep'),
  })
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { ...init, cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect(press({ key: 'Enter' })).toBe(true)
  expect(press({ key: '7' })).toBe(false)
  expect(press({ key: 'r', ctrlKey: true })).toBe(false)
  expect(press({ key: 'F5' })).toBe(false)
  video.click()
  window.dispatchEvent(new Event('popstate'))
  window.dispatchEvent(new Event('pagehide'))
  on = false
  expect(press({ key: 'Escape' })).toBe(false)
  keys.to(undefined)
  press({ key: 'Enter' })
  expect(heard).toEqual(['ok', '7', 'ok', 'back', 'keep'])
})

/** A `<video>` whose events the test says: the DOM's own one opens any file
 * at once. */
class FakeVideo extends EventTarget {
  src = ''
  currentTime = 0
  duration = 0
  paused = true
  error = null
  videoWidth = 1920
  webkitAudioDecodedByteCount: number | undefined = undefined
  /** What was played: a jump starts another range. */
  ranges: [number, number][] = []
  get played() {
    return {
      length: this.ranges.length,
      start: (at: number) => this.ranges[at]![0],
      end: (at: number) => this.ranges[at]![1],
    }
  }
  load = () => undefined
  pause = () => void (this.paused = true)
  play = vi.fn<() => Promise<void>>()
  getAttribute = () => this.src
  removeAttribute = () => void (this.src = '')
}
function browserPlayer(width = 1920) {
  const video = new FakeVideo()
  video.videoWidth = width
  const player = new VideoPlayer(
    video as unknown as HTMLVideoElement,
    document.createElement('span'),
  )
  const heard: unknown[] = []
  player.heard = (event) => void heard.push(event)
  const says = (event: string) => video.dispatchEvent(new Event(event))
  return { video, player, heard, says }
}

test('a file opens at its place, and one with no picture does not', async () => {
  const { video, player, says } = browserPlayer()
  const opened = player.open('https://files.example/a.mkv', 90_000)
  says('loadedmetadata')
  expect(video.currentTime).toBe(90)
  says('canplay')
  expect(await opened).toBeUndefined()

  const deaf = browserPlayer(0)
  const blind = deaf.player.open('https://files.example/a.mkv', 0)
  deaf.says('canplay')
  expect(await blind).toBe('media_decoder')
})

test('a file that fails says so as it opens, and later, but not once closed', async () => {
  const { player, heard, says } = browserPlayer()
  const failed = player.open('https://files.example/a.mkv', 0)
  says('error')
  expect(await failed).toBe('media_error')
  const opened = player.open('https://files.example/b.mkv', 0)
  says('canplay')
  await opened
  says('error')
  expect(heard).toEqual([{ failed: 'media_error' }])
  player.close()
  says('error')
  expect(heard).toHaveLength(1)
})

test.each([
  [1, 'media_error'],
  [2, 'media_error_2'],
  [3, 'media_decoding'],
  [4, 'media_error'],
])('the browser says %i of a file that failed: %s', async (code, reason) => {
  const { video, player, heard, says } = browserPlayer()
  Object.assign(video, { error: { code } })
  const failed = player.open('https://files.example/a.mkv', 0)
  says('error')
  expect(await failed).toBe(reason)
  const opened = player.open('https://files.example/b.mkv', 0)
  says('canplay')
  await opened
  says('error')
  expect(heard).toEqual([{ failed: reason }])
})

test('a film the page feeds says itself why it ended', async () => {
  const { player, heard, says } = browserPlayer()
  let ends = (_reason: string) => {}
  const film = {
    start: (_video: unknown, _at: number, lost: typeof ends) => {
      ends = lost
    },
    stop: () => undefined,
  }
  const opening = player.open('', 0, film)
  ends('media_error')
  expect(await opening).toBe('media_error')
  const opened = player.open('', 0, film)
  says('canplay')
  await opened
  ends('media_stalled')
  expect(heard).toEqual([{ failed: 'media_stalled' }])
})

test('a TV with audio alone gives back the unseen time once', async () => {
  vi.useFakeTimers()
  const { video, film, run } = filmingVideo()
  const player = new VideoPlayer(video, document.createElement('span'))
  const heard: unknown[] = []
  let position = 0
  player.heard = (event) => {
    if (typeof event === 'object') position = player.now().position
    heard.push(event)
  }
  film.opens = true
  film.picture = false
  await player.open('https://files.example/a.mkv', 90_000)
  await player.play()
  await run(16_000)
  expect(heard).toContainEqual({ failed: 'media_first_frame' })
  expect(position).toBe(90_000)
  player.close()
  await run(16_000)
  expect(heard.filter((event) => typeof event === 'object')).toHaveLength(1)
})

test('a file that never opens, or stops loading, is given up', async () => {
  vi.useFakeTimers()
  const { video, player, heard, says } = browserPlayer()
  const late = player.open('https://files.example/a.mkv', 0)
  await vi.advanceTimersByTimeAsync(45_000)
  expect(await late).toBe('media_stalled')
  const opened = player.open('https://files.example/b.mkv', 0)
  says('canplay')
  await opened
  video.paused = false
  says('waiting')
  await vi.advanceTimersByTimeAsync(20_000)
  // It went on, and the next wait counts from its own start.
  says('timeupdate')
  says('waiting')
  await vi.advanceTimersByTimeAsync(20_000)
  expect(heard).not.toContainEqual({ failed: 'media_stalled' })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(heard).toContainEqual({ failed: 'media_stalled' })
})

test('a file with no sound says so once, in a browser that counts it', async () => {
  const { video, player, heard, says } = browserPlayer()
  const plays = async (bytes: number | undefined, seconds: number) => {
    video.ranges = []
    const opened = player.open('https://files.example/a.mkv', 0)
    says('canplay')
    await opened
    video.paused = false
    video.webkitAudioDecodedByteCount = bytes
    for (let at = 0; at <= seconds; at += 0.5) {
      video.ranges = [[0, at]]
      says('timeupdate')
    }
  }
  // It may say zero of every file: nothing is known of it yet.
  await plays(0, 5)
  await plays(undefined, 5)
  expect(heard).toEqual([])
  await plays(4096, 5)
  await plays(0, 2)
  expect(heard).toEqual([])
  await plays(0, 5)
  expect(heard).toEqual([{ failed: 'media_silent' }])
  // A jump is not time played.
  await plays(0, 0.5)
  video.ranges.push([600, 600])
  says('timeupdate')
  expect(heard).toEqual([{ failed: 'media_silent' }])
})

test('only a refusal to start with sound asks for a key', async () => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  const { video, player } = browserPlayer()
  const start = video.play.mockResolvedValue(undefined)
  expect(await player.play()).toBe(true)
  start.mockRejectedValue(new DOMException('', 'NotAllowedError'))
  expect(await player.play()).toBe(false)
  start.mockRejectedValue(new DOMException('', 'AbortError'))
  expect(await player.play()).toBe('media_error')
  const paused = player.play()
  player.pause()
  expect(await paused).toBe(true)
})

test('a code is confirmed only by a reply of the site', async () => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  const replies = [
    new Response('<h1>Welcome</h1>'),
    Response.json({ id: 'tv' }),
  ]
  const site = tvSite(async () => replies.shift()!)
  const code = { pollToken: 'poll' } as Parameters<typeof site.confirmed>[0]
  expect(await site.confirmed(code)).toBe('waiting')
  expect(await site.confirmed(code)).toBe('confirmed')
})

test('a reply of no use leaves its reason in the log, by the action and the status alone', async () => {
  vi.useFakeTimers()
  const warned = vi.spyOn(console, 'warn').mockReturnValue(undefined)
  const page = '<h1>private</h1>'
  const replies = [
    () => new Response(page, { status: 502 }),
    () => Response.json({ error: 'private' }, { status: 503 }),
    () => new Response(page),
    () => new Response(null, { status: 204 }),
    () => Response.json({ error: 'unauthorized' }, { status: 401 }),
    () => Response.json({ name: 'private' }),
  ]
  const site = tvSite(async (_, init) => {
    const reply = replies.shift()
    if (reply) return reply()
    return new Promise((_resolve, fail) =>
      init!.signal!.addEventListener('abort', () =>
        fail(new DOMException('', 'AbortError')),
      ),
    )
  })
  await site.casa()
  await site.code()
  await site.casa()
  await site.asking('desfecho', {})
  await site.casa()
  await site.casa()
  expect(warned.mock.calls).toEqual([
    ['TV page:', 'perfis', 502],
    ['TV page:', 'codigo', 503],
    ['TV page:', 'perfis', 200],
  ])
  // One that did not come in its time is not a lost one.
  const late = site.casa()
  await vi.advanceTimersByTimeAsync(15_000)
  expect(await late).toEqual({ error: 'network_timeout' })
  expect(warned.mock.lastCall).toEqual(['TV page:', 'perfis', 'late'])
})

test('what the site says of a PIN, and of no connection', async () => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  const request = vi.fn<typeof fetch>()
  const site = tvSite(request)
  const said = (status: number, body: object = {}) =>
    request.mockResolvedValueOnce(Response.json(body, { status }))
  said(200, { confirmed: true })
  expect(await site.unlock('ana', '0482')).toBe('opened')
  expect(request.mock.calls[0]![1]).toMatchObject({
    headers: { 'x-finder-device': 'web-tv' },
    body: '{"person":"ana","pin":"0482"}',
  })
  said(403)
  expect(await site.unlock('ana', '1111')).toEqual({ code: 'pin' })
  said(429, { error: 'busy', wait: 120 })
  expect(await site.unlock('ana', '1111')).toEqual({
    code: 'wait',
    message: '120',
  })
  request.mockRejectedValueOnce(new TypeError('offline'))
  expect(await site.unlock('ana', '0482')).toBeNull()
  // A gateway's own 403 says nothing of the PIN, and its 429 has no time.
  const gateway = (status: number, page: string | null) =>
    request.mockResolvedValueOnce(new Response(page, { status }))
  gateway(403, '<h1>Forbidden</h1>')
  expect(await site.unlock('ana', '0482')).toBeNull()
  for (const page of ['<h1>Too many</h1>', null]) {
    gateway(429, page)
    expect(await site.unlock('ana', '0482')).toEqual({
      code: 'wait',
      message: '60',
    })
  }
  said(200, { position: 0, revisions: [] })
  await site.asking('posicao', { film: 'tt1' })
  expect(request.mock.lastCall![1]).toMatchObject({ keepalive: true })
  said(204)
  await site.asking('desfecho', { finished: 'other' })
  expect(request.mock.lastCall![1]).toMatchObject({ keepalive: true })
})

test('a gateway page is a failure of the service, not a lost connection (#4671)', async () => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  const request = vi.fn<typeof fetch>()
  const site = tvSite(request)
  for (const [body, status] of [
    ['<html>', 502],
    [null, 503],
  ] as const) {
    request.mockImplementation(async () => new Response(body, { status }))
    expect(await site.casa()).toEqual({ error: 'gateway_error' })
    expect(await site.code()).toBe('service')
  }
  request.mockImplementation(async () => new Response('<html>'))
  expect(await site.casa()).toEqual({ error: 'http_error' })
  expect(await site.code()).toBe('service')
  request.mockRejectedValue(new TypeError('offline'))
  expect(await site.casa()).toEqual({ error: 'network_error' })
  expect(await site.code()).toBe('offline')
})

test('a request past its limit is late, and one whose status came keeps it (#4671)', async () => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  const site = tvSite(
    (_, init) =>
      new Promise((_done, fail) =>
        init!.signal!.addEventListener('abort', () =>
          fail(new DOMException('', 'AbortError')),
        ),
      ),
  )
  const asked = Promise.all([site.casa(), site.code()])
  await vi.advanceTimersByTimeAsync(15_000)
  expect(await asked).toEqual([{ error: 'network_timeout' }, 'late'])

  // The page of a gateway that never ends.
  const cut = tvSite(async (_, init) => {
    const body = new ReadableStream({
      start: (stream) =>
        init!.signal!.addEventListener('abort', () =>
          stream.error(new DOMException('', 'AbortError')),
        ),
    })
    return new Response(body, { status: 502 })
  })
  const refused = cut.casa()
  await vi.advanceTimersByTimeAsync(15_000)
  expect(await refused).toEqual({ error: 'gateway_error' })
})

const tastes = {
  preferredAudioLanguage: 'original',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: [],
  autoplay: true,
  autoSkip: false,
  maxResolution: 0,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleAutosync: false,
}
/** What the line of a subtitle takes from a profile. */
function dressed(more: Partial<Parameters<typeof dressLine>[1]>) {
  document.body.innerHTML = '<div class="cues"><div><span></span></div></div>'
  const line = document.querySelector('span')!
  dressLine(line, { ...tastes, ...more })
  const read = (name: string) => line.style.getPropertyValue(name)
  return {
    text: read('--cue-color'),
    edge: read('--cue-edge'),
    line: read('--cue-line'),
    back: read('--cue-back'),
    size: line.style.fontSize,
    bottom: line.closest<HTMLElement>('.cues')!.style.bottom,
  }
}

test('a subtitle takes the look of the profile: the default, sliders and colours (#3944)', () => {
  expect(dressed({})).toEqual({
    text: '#FFB52E',
    edge: '#000000',
    line: '1',
    back: '#00000000',
    size: '1em',
    bottom: '6%',
  })
  expect(
    dressed({
      subtitleScale: 150,
      subtitleColor: '#4DD0E1',
      subtitleEdgeWidth: 200,
      subtitleEdgeColor: '#424242',
      subtitleBackground: 50,
      subtitleBackgroundColor: '#0D2B52',
      subtitlePosition: '40%',
    }),
  ).toEqual({
    text: '#4DD0E1',
    edge: '#424242',
    line: '2',
    back: '#0D2B5280',
    size: '1.5em',
    bottom: '40%',
  })
})

test('a tall and large subtitle keeps its three lines in the picture, as in the app', () => {
  const at = (subtitleScale: number, subtitlePosition: string) =>
    Number.parseFloat(dressed({ subtitleScale, subtitlePosition }).bottom)
  at(100, 'top')
  expect(document.body.classList.contains('high-cues')).toBe(true)
  at(100, 'bottom')
  expect(document.body.classList.contains('high-cues')).toBe(false)
  // The size of `.cues` in a picture of 16:9, by the height of its line.
  const line = 2.8 * (16 / 9) * 1.3
  for (const scale of [50, 100, 155, 200])
    for (const position of ['80%', 'top', '60%'])
      expect(at(scale, position) + (3 * line * scale) / 100).toBeLessThan(100)
  expect(at(50, '80%')).toBe(80)
  expect(at(200, '40%')).toBe(40)
})

test('the waiting TV checks the selected profile before showing a recovered code', async () => {
  playbackClock()
  const code = 'a'.repeat(32)
  const casa = {
    household: 'home',
    name: 'Casa',
    playback: true,
    profiles: [
      { person: 'one', name: 'A', locked: true },
      { person: 'two', name: 'B' },
    ],
  } as Casa
  playbackCodes(true).rememberCode(code, tvProfile('home', 'one'))
  const lock = vi.fn<() => Promise<null>>(async () => null)
  const { button } = diagnostics(casa, {
    casa: async () => casa,
    unlock: async (_, pin) => (pin === '1234' ? 'opened' : null),
    lock,
  })
  document.body.append(button)
  button.click()
  button.click()
  await vi.advanceTimersByTimeAsync(0)
  await latestCode(tvProfile('home', 'one'))
  expect(button.textContent).not.toContain(code)
  await vi.advanceTimersByTimeAsync(5000)
  button.click()
  document.querySelector('input')!.value = '1234'
  button.click()
  await vi.advanceTimersByTimeAsync(0)
  await latestCode(tvProfile('home', 'one'))
  expect(lock).toHaveBeenCalledOnce()
  expect(button.textContent).toContain(code)
  await vi.advanceTimersByTimeAsync(30000)
  expect(button.textContent).not.toContain(code)
  button.click()
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
  button.click()
  await vi.advanceTimersByTimeAsync(0)
  await latestCode(tvProfile('home', 'one'))
  expect(button.textContent).toBe('Sem código recente')
  await forgetTvCodes()
  expect(await latestCode(tvProfile('home', 'one'))).toBeUndefined()
})
