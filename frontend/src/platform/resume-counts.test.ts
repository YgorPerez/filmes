// The same direct files behind a Cast receiver and a TV browser, from what the
// remote sends to the file that plays, and what the server counts of it (#4962).
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  ask,
  browser,
  casa,
  chromecast,
  failed,
  idOf,
  order,
  plays,
  prompt,
  services,
  slow,
  THREE,
  TV,
  type Acts,
  type Client,
  type Files,
  type Post,
} from '../../test/direct-resume'
import { closeFileTracks, recordTracks } from '../../server/file-tracks'
import { closeServerStages, serverStages } from '../../server/playback-stages'

const logged: string[] = []
beforeEach(() => {
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  logged.length = 0
  vi.spyOn(console, 'log').mockImplementation(
    (line: string) => void logged.push(line),
  )
  closeServerStages()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  closeFileTracks()
  closeServerStages()
})

const DUAL = 'Film.2021.1080p.H264.AAC.Dual.German.mp4'
/** One resume as the server counts it, from none. */
async function counted(post: Post, observed?: object, more: object = {}) {
  closeServerStages()
  await order(post, observed, { refresh: false, resumed: true, ...more })
  const { resumes, copies } = serverStages().report()
  return {
    resumes: resumes.map(({ mode, first, reason, opened, count }) =>
      [mode, first, reason, opened, count].join(' '),
    ),
    copies: copies.map(({ status }) => status),
  }
}

test('a resume counts why its first file changed or stayed, and how the one it opened had opened', async () => {
  const post = await casa(useFixture())
  const alike: Files = { a: { seeds: 90 }, b: { seeds: 80 } }
  services(alike)
  const cases = [
    [slow('a'), 'slow unseen-copy unseen', ['unseen']],
    [{ ...slow('a'), ...prompt('b') }, 'slow prompt-copy prompt', ['prompt']],
    [prompt('b'), 'unseen prompt-copy prompt', ['prompt']],
    [slow('a', 'b'), 'slow slow-copies slow', ['slow']],
    [{ ...slow('a'), ...failed('b') }, 'slow failed-copies slow', ['failed']],
    [{ ...failed('a'), ...slow('b') }, 'failed slow-copy slow', ['slow']],
    [failed('a', 'b'), 'failed failed-copies failed', ['failed']],
    [prompt('a'), 'prompt already-prompt prompt', ['unseen']],
    // Nothing says how any of them opens.
    [undefined, 'unseen no-timing unseen', ['unseen']],
  ] as const
  for (const [observed, said, copies] of cases)
    expect(await counted(post, observed)).toEqual({
      resumes: [`cast ${said} 1`],
      copies,
    })
})

test('a slow file kept for want of an equivalent says what the others lack', async () => {
  const post = await casa(useFixture())
  const beside = (name: string): Files => ({ a: { seeds: 90 }, b: { name } })
  const cases: [Files, reason: string, copies: string[]][] = [
    [{ a: {} }, 'only-file', []],
    [{ a: {}, b: { unready: true } }, 'no-equivalent', ['not-ready']],
    [
      beside('Film.2021.1080p.H264.AAC.German.mkv'),
      'no-equivalent',
      ['not-direct'],
    ],
    // A resume may not open a recording by itself (#4331).
    [beside('Film.2021.CAM.1080p.H264.AAC.German.mp4'), 'only-file', []],
    [beside(DUAL), 'no-equivalent', ['unsettled']],
    [
      beside('Film.2021.720p.H264.AAC.German.mp4'),
      'no-equivalent',
      ['different'],
    ],
    [
      { a: { seeds: 90, size: 12 }, b: { size: 1.2 } },
      'no-equivalent',
      ['different'],
    ],
  ]
  for (const [files, reason, copies] of cases) {
    services(files)
    expect(await counted(post, slow('a'))).toEqual({
      resumes: [`cast slow ${reason} slow 1`],
      copies,
    })
  }
  // Cast goes straight to the single voice. The TV browser keeps its order.
  services({ a: { seeds: 90, name: DUAL }, b: {} })
  expect(await counted(post, slow('a'))).toEqual({
    resumes: ['cast unseen no-equivalent unseen 1'],
    copies: ['unsettled'],
  })
  expect(await counted(post, slow('a'), { capabilities: TV })).toEqual({
    resumes: ['browser slow first-unfit slow 1'],
    copies: ['ranked-apart'],
  })
  // As a TV asks: by the languages of the profile, and not for a single one.
  services(beside('Film.2021.1080p.H264.AAC.Italian.mp4'))
  const profile = { requestedAudio: undefined, audio: 'de' }
  expect(await counted(post, slow('a'), profile)).toEqual({
    resumes: ['cast slow no-equivalent slow 1'],
    copies: ['different'],
  })
  // Each kind once for each resume, however many files are of it.
  services({ ...THREE, d: { name: DUAL }, e: {} })
  expect(await counted(post, slow('a'))).toEqual({
    resumes: ['cast slow unseen-copy unseen 1'],
    copies: ['unseen', 'unsettled'],
  })
})

const german = (channels = 2) => ({
  source: 'provider' as const,
  video: { codec: 'h264', width: 1920, height: 800 },
  audio: [
    { language: 'de', codec: 'aac', channels, role: null, default: null },
  ],
})

test('a slow file that stays first only because the server has read its tracks is counted apart', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: { seeds: 80 } })
  recordTracks(idOf('a'), german())
  for (const [mode, capabilities] of [
    ['cast', undefined],
    ['browser', TV],
  ] as const) {
    const more = capabilities && { capabilities }
    expect(await counted(post, slow('a'), more)).toEqual({
      resumes: [`${mode} slow tracks-unread slow 1`],
      copies: ['tracks-unread'],
    })
  }
  // Read too, it is one that may play in its place, or one that may not.
  recordTracks(idOf('b'), german(6))
  expect(await counted(post, slow('a'))).toEqual({
    resumes: ['cast slow no-equivalent slow 1'],
    copies: ['not-direct'],
  })
  recordTracks(idOf('b'), german())
  expect(await counted(post, slow('a'))).toEqual({
    resumes: ['cast slow unseen-copy unseen 1'],
    copies: ['unseen'],
  })
})

test('tracks that leave a language out were read all the same (#4959)', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: { seeds: 80 } })
  const { audio, ...tracks } = german()
  const unsaid = { ...audio[0]!, language: null }
  recordTracks(idOf('a'), { ...tracks, audio: [unsaid, ...audio] })
  expect(await counted(post, slow('a'))).toEqual({
    resumes: ['cast slow tracks-unread slow 1'],
    copies: ['tracks-unread'],
  })
})

test('a file the request may not open does not explain the resume (#4959)', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: { seeds: 80 } })
  expect(await counted(post, slow('a'), { blocked: [idOf('b')] })).toEqual({
    resumes: ['cast slow only-file slow 1'],
    copies: [],
  })
  expect(await counted(post, slow('a'), { blocked: [idOf('a')] })).toEqual({
    resumes: ['cast unseen only-file unseen 1'],
    copies: [],
  })
})

test('a file the debrid still prepares counts its resume once, when it opens (#4959)', async () => {
  const post = await casa(useFixture())
  const more = { refresh: false, resumed: true }
  services({ a: { unready: true } })
  for (let asked = 0; asked < 3; asked++)
    expect((await ask(post, undefined, more)).status).toBe(409)
  expect(kept()).toEqual([])
  services({ a: {} })
  expect((await ask(post, undefined, more)).status).toBe(200)
  expect(kept()).toEqual(['cast unseen only-file unseen 1'])
})

const TVS = {
  cast: chromecast,
  browser: async (post: Post, acts?: Acts): Promise<Client> =>
    browser(post, acts),
}
/** All the server counted, as `counted` says it. */
const kept = () =>
  serverStages()
    .report()
    .resumes.map(({ mode, first, reason, opened, count }) =>
      [mode, first, reason, opened, count].join(' '),
    )
const letters = ({ opens }: Client) =>
  opens.map(({ url }) => /(\w)\.mp4$/.exec(url)![1]).join('')

describe.each(Object.entries(TVS))(
  '%s, from the remote to the file',
  (mode, tv) => {
    test('equal copies go by the list, and the slow one stays behind them', async () => {
      const post = await casa(useFixture())
      const given = services({
        a: { seeds: 90 },
        b: { seeds: 80, name: DUAL },
        c: { seeds: 70 },
        d: { seeds: 70 },
      })
      const it = await tv(post, { takes: { c: 5000 } })
      it.send()
      await plays(it, 'a', 1)
      it.send()
      // 'c' and 'd' tie in everything: the first of the list opens.
      await plays(it, 'c', 2)
      it.send()
      // 5 s say nothing of it, so the same tie ends the same way.
      await plays(it, 'c', 3)
      expect(given.join('')).toBe('acc')
      expect(kept()).toEqual([
        `${mode} slow unseen-copy unseen 2`,
        `${mode} unseen no-timing unseen 1`,
      ])
    })

    test('with no equivalent the slow file opens again', async () => {
      const post = await casa(useFixture())
      const given = services({ a: { seeds: 90 }, b: { name: DUAL } })
      const it = await tv(post)
      it.send()
      await plays(it, 'a', 1)
      it.send()
      await plays(it, 'a', 2)
      expect(given.join('')).toBe('aa')
      expect(kept()).toEqual([
        `${mode} slow no-equivalent slow 1`,
        `${mode} unseen no-equivalent unseen 1`,
      ])
    })

    test('when the copy that went ahead fails, the slow file plays where the film stopped', async () => {
      const post = await casa(useFixture())
      const given = services(THREE)
      const acts: Acts = {}
      const it = await tv(post, acts)
      it.send()
      await plays(it, 'a', 1)
      acts.fails = ['c']
      it.send()
      await plays(it, 'a', 3)
      expect(given.join('')).toBe('aca')
      expect(kept()).toEqual([
        `${mode} slow next-file slow 1`,
        `${mode} slow unseen-copy unseen 1`,
        `${mode} unseen no-timing unseen 1`,
      ])
    })

    test('taken back while the copy opens, nothing plays, and nothing is learned of it', async () => {
      const post = await casa(useFixture())
      const given = services(THREE)
      const acts: Acts = {}
      const it = await tv(post, acts)
      it.send()
      await plays(it, 'a', 1)
      let opens = () => {}
      acts.held = new Promise((resolve) => (opens = resolve))
      it.send()
      await vi.waitFor(() => expect(letters(it)).toBe('ac'))
      it.cancel()
      opens()
      await new Promise(setImmediate)
      expect(it.video.playing).toBe(false)
      acts.held = undefined
      expect(given.join('')).toBe('ac')
      it.send()
      await plays(it, 'c', 3)
      // The copy opened within 4 s, but nobody was waiting for it.
      expect(it.asked.at(-1)!.observed).toEqual(slow('a'))
    })
  },
)

test('a file picked by hand is no automatic resume, and is the one that opens', async () => {
  const post = await casa(useFixture())
  const given = services(THREE)
  const it = await chromecast(post)
  it.send()
  await plays(it, 'a', 1)
  it.send()
  await plays(it, 'c', 2)
  const before = kept()
  it.pick(2)
  await plays(it, 'a', 3)
  expect(it.source()).toBe(2)
  expect(kept()).toEqual(before)
  it.send(0)
  await vi.waitFor(() => expect(letters(it)).toBe('acaa'))
  // From the start it is no resume: the list is as it always was.
  expect(kept()).toEqual(before)
  expect(given.join('')).toBe('acaa')
})

test('no other player is reordered or counted, whatever it says it saw', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: {} })
  const on = (device: string) => ({ context: { device, network: 'unknown' } })
  const app = { browser: undefined, capabilities: { video: ['H.264'] } }
  const players = {
    'phone app': { ...app, ...on('phone') },
    'Android TV and Fire TV app': app,
    'phone web': { capabilities: TV, ...on('phone') },
    'computer web': { capabilities: TV, ...on('desktop') },
    'a TV with a quality picked': { capabilities: TV, pickedQuality: true },
  }
  for (const [player, more] of Object.entries(players)) {
    expect({ player, ...(await counted(post, slow('a'), more)) }).toEqual({
      player,
      resumes: [],
      copies: [],
    })
    expect(await order(post, slow('a'), more)).toBe('ab')
  }
})

test('the counts and the log say nothing of the film, the files or who watches', async () => {
  const post = await casa(useFixture())
  services(THREE)
  const it = await chromecast(post)
  it.send()
  await plays(it, 'a', 1)
  it.send()
  await plays(it, 'c', 2)
  const { resumes, copies } = serverStages().report()
  const lines = logged.filter((line) => line.startsWith('resume:'))
  expect(lines).toEqual([
    'resume: cast first=unseen reason=no-timing opened=unseen copies=unseen,unsettled',
    'resume: cast first=slow reason=unseen-copy opened=unseen copies=unseen,unsettled',
  ])
  const said = lines.join() + JSON.stringify([resumes, copies])
  expect(said).not.toMatch(/tt\d|http|[a-f0-9]{40}|\.mp4|Film|bruno|casa/)
})
