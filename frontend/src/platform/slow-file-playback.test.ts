import {
  stepped,
  recovering,
  idOf,
  urlOf,
  byHand,
  sequence,
  type File,
  casa,
  held,
  lower,
  abc,
  HALF,
  ALL,
  said,
  picks4K,
  bothKeys,
  english,
  silentAndRefused,
  ORDERS,
  TV,
  HELD_720,
  picks720,
  sd,
  hd,
} from '../../test/slow-file-playback'
import { expect, test } from 'vite-plus/test'
import { type DebridService } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { rejected } from '../../test/real-debrid'
import { SLOW_LAST_FILE, SLOW_STEP } from '../../test/slow-last-file'
import { refusedBy } from '../../test/torbox'

test.each([
  ['its state', 'info a', stepped, ['info a', 'info b', 'link b']],
  ['its link', 'link a', stepped, ['info a', 'link a', 'info b', 'link b']],
  [
    'its state, for an older client',
    'info a',
    {},
    ['info a', 'info b', 'link b'],
  ],
  [
    'its state, after another file failed',
    'info a',
    recovering,
    ['info a', 'info b', 'link b'],
  ],
  [
    'its link, after another file failed',
    'link a',
    recovering,
    ['info a', 'info b', 'link a', 'link b'],
  ],
])(
  'a file that gives no answer to %s leaves half of the time to the next, and the key works on',
  async (_, name, body, requests) => {
    const { silent, device } = await casa(useFixture(), {
      a: held,
      b: lower,
    })
    silent.add(name)
    expect(await device(body)).toMatchObject({
      status: 200,
      ms: HALF,
      url: urlOf('b'),
      skipped: 1,
      asked: ['torrents', ...requests],
    })
    expect(said('file stalled')).toEqual([
      'Finder resolver file stalled real-debrid',
    ])
    expect(said('account_down')).toEqual([])
    // It is no refusal: the next play asks for it again.
    silent.clear()
    expect(await device()).toMatchObject({ ms: 0, url: urlOf('a') })
  },
)

test('a player learns which file was slow, and asks for it no more in the play', async () => {
  const { silent, device } = await casa(useFixture(), abc)
  silent.add('info a')
  const played = await device()
  expect(played).toMatchObject({
    fileId: idOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
    remaining: 1,
  })
  const next = { step: true, failedFiles: [idOf('a'), idOf('b')] }
  expect(await device(next)).toMatchObject({
    ms: 0,
    url: urlOf('c'),
    asked: ['info c', 'link c'],
  })
})

test.each([
  ['at first', stepped],
  ['after another file failed', recovering],
])(
  'when the next file does not open either, %s, the player goes on without both',
  async (_, body) => {
    const { rd, silent, device } = await casa(useFixture(), abc)
    silent.add('info a')
    rd.hooks.set('unrestrict/link', () => rejected(451, 35))
    expect(await device(body)).toMatchObject({
      status: 202,
      advance: { fileId: idOf('b'), reason: 'file_restricted', remaining: 1 },
      failures: { [idOf('a')]: 'file_stalled' },
    })
  },
)

test('of three files after a failure, the two read together may both be slow', async () => {
  const { silent, device } = await casa(useFixture(), abc)
  silent.add('info a').add('info b')
  expect(await device(recovering)).toMatchObject({
    ms: HALF,
    url: urlOf('c'),
    failures: { [idOf('a')]: 'file_stalled', [idOf('b')]: 'file_stalled' },
    asked: ['torrents', 'info a', 'info b', 'info c', 'link c'],
  })
})

test('a file that answers within its half plays', async () => {
  const { slow, device } = await casa(useFixture(), { a: held, b: lower })
  slow.set('info a', 7000)
  expect(await device()).toMatchObject({
    ms: 7000,
    url: urlOf('a'),
    asked: ['torrents', 'info a', 'link a'],
  })
})

test('the next file has all the time that is left', async () => {
  const { silent, slow, device } = await casa(useFixture(), abc)
  silent.add('info a')
  slow.set('info b', 7000)
  expect(await device()).toMatchObject({ ms: HALF + 7000, url: urlOf('b') })
})
const uhd = { held: true, quality: '2160p' }
const episode = { ...stepped, film: 'tt9050703', season: 2, episode: 1 }

test('an automatic episode opens another UHD after three silent seconds', async () => {
  const { silent, device } = await casa(useFixture(), {
    a: uhd,
    b: uhd,
    c: held,
  })
  silent.add('info a')
  expect(await device(episode)).toMatchObject({
    ms: 3000,
    url: urlOf('b'),
    asked: ['torrents', 'info a', 'info b', 'link b'],
  })
})

test('no lower quality takes the place of a slow file of the quality she picked', async () => {
  const { slow, device } = await casa(useFixture(), { a: uhd, b: held })
  slow.set('info a', 9000)
  expect(await device(picks4K)).toMatchObject({
    ms: 9000,
    url: urlOf('a'),
    asked: ['torrents', 'info a', 'link a'],
  })
})

test.each([
  ['a film', {}],
  ['the next episode', { film: 'tt9050703', season: 2, episode: 1 }],
])(
  'a quality kept from an earlier play gives way in %s, as Automática does',
  async (_, title) => {
    const { silent, device } = await casa(useFixture(), { a: uhd, b: held })
    silent.add('info a')
    const kept = { ...stepped, ...title, exactQuality: 2160 }
    expect(await device(kept)).toMatchObject({
      ms: 'episode' in title ? 8000 : HALF,
      url: urlOf('b'),
      failures: { [idOf('a')]: 'file_stalled' },
    })
  },
)

test('another file of the quality she picked takes the place of a silent one', async () => {
  const files = { a: uhd, b: uhd, c: held }
  const { silent, device } = await casa(useFixture(), files)
  silent.add('info a')
  expect(await device(picks4K)).toMatchObject({
    ms: HALF,
    url: urlOf('b'),
    fileId: idOf('b'),
    failures: { [idOf('a')]: 'file_stalled' },
  })
  // After it, what is left is only lower: the last one keeps its time, and the
  // next request goes down.
  silent.add('info b')
  const left = { ...picks4K, failedFiles: [idOf('a')] }
  expect(await device(left)).toMatchObject({
    status: 202,
    ms: ALL,
    advance: { fileId: idOf('b'), slow: true, remaining: 1 },
  })
  const both = { ...picks4K, failedFiles: [idOf('a'), idOf('b')] }
  expect(await device(both)).toMatchObject({ ms: 0, url: urlOf('c') })
})

test('a slow file stays in the list, with its own reason', async () => {
  const { silent, device } = await casa(useFixture(), { a: uhd, b: held })
  silent.add('info a')
  for (const body of [stepped, recovering]) {
    const { rejectedFiles, sourceDetails, failures, remaining } = await device({
      ...body,
      sources: true,
    })
    expect(rejectedFiles).toBeUndefined()
    expect(failures).toEqual({ [idOf('a')]: 'file_stalled' })
    expect(sourceDetails!.map(({ fileId }) => fileId)).toEqual([
      idOf('a'),
      idOf('b'),
    ])
    // The search goes on without it.
    expect(remaining).toBe(0)
  }
})

test.each(ORDERS)(
  'the last file of hers slow with one key and refused by the other, %s: the answer asks for another language',
  async (_, order, ms) => {
    const { device } = await silentAndRefused(
      useFixture(),
      { a: bothKeys, b: english },
      order,
    )
    const only = { ...stepped, audio: 'pt-BR', acceptedAudio: ['pt-BR'] }
    const { asked, ...answer } = await device(only)
    expect(answer).toEqual({ status: 404, ms, ...SLOW_LAST_FILE })
    // Nothing of the English file is asked for, and nothing of hers twice.
    expect(asked.filter((name) => name.endsWith(' b'))).toEqual([])
    for (const name of ['link a', 'torbox requestdl'])
      expect(asked.filter((one) => one === name).length).toBeLessThan(2)
    expect(said('household key account_down')).toEqual([])
  },
)

test.each(ORDERS)(
  'with no other file, %s, it did not open and is told as slow',
  async (_, order, ms) => {
    for (const body of [stepped, {}, byHand('a')]) {
      sequence.made++
      const { device } = await silentAndRefused(
        useFixture(),
        { a: bothKeys },
        order,
      )
      const { asks, ...answer } = await device(body)
      expect(answer).toMatchObject({
        status: 404,
        ms,
        error: 'no_source',
        failures: { [idOf('a')]: 'file_stalled' },
      })
      expect(asks).toBeUndefined()
    }
  },
)

test.each(['silent', 'refused'] as const)(
  'a last file slow with one key and refused by the other after another one failed, the %s key first, takes no more than the play has',
  async (first) => {
    const { device } = await silentAndRefused(
      useFixture(),
      { a: bothKeys },
      { first },
    )
    expect(await device(recovering)).toMatchObject({
      status: 404,
      ms: ALL,
      error: 'no_source',
      failures: { [idOf('a')]: 'file_stalled' },
    })
  },
)

/** Nothing of the first file, and then nothing in time of the one that the first
 * key refuses: the time ends with another file never asked for. */
const leftOver = async (fixture: Fixture, files: Record<string, File>) => {
  const made = await silentAndRefused(fixture, files, { first: 'refused' })
  made.silent.add('info d')
  return made
}

test.each([
  ['at first', stepped],
  ['after another file failed', recovering],
])(
  'when the time ends on a slow file, %s, a stepped play goes on to the file never asked for',
  async (_, body) => {
    const files = { d: held, a: bothKeys, c: lower }
    const { rd, silent, device } = await leftOver(useFixture(), files)
    const { asked, ...answer } = await device(body)
    expect(answer).toEqual({ status: 202, ms: ALL, ...SLOW_STEP })
    expect(asked).not.toContain('link c')
    silent.clear()
    rd.hooks.clear()
    const next = { step: true, failedFiles: [idOf('d'), idOf('a')] }
    expect(await device(next)).toMatchObject({ ms: 0, url: urlOf('c') })
  },
)

/** One key refuses A at once and the other says nothing of it until the time
 * ends. B is of neither, and has to be downloaded. */
async function toDownload(
  fixture: Fixture,
  services: readonly DebridService[],
  before: Record<string, File> = {},
  after: Record<string, File> = {},
) {
  const quality = '720p'
  const made = await casa(
    fixture,
    {
      ...before,
      a: { ...bothKeys, quality },
      b: { quality, neverReady: true },
      ...after,
    },
    { services: [...services] },
  )
  if (services[0] === 'torbox')
    made.box.hooks.set('torrents/requestdl', refusedBy(403, 'ITEM_NOT_ALLOWED'))
  else
    made.rd.hooks.set('unrestrict/link', () =>
      made.asked.at(-1) === 'link a' ? rejected(451, 35) : undefined,
    )
  made.silent.add(services[0] === 'torbox' ? 'info a' : 'torbox requestdl')
  return made
}

test.each<[string, object, number]>([
  ['the page of a TV and Cast', TV, ALL],
  ['Cast after a quality she picked', HELD_720, ALL],
  ['Cast with "Só estes"', { ...HELD_720, acceptedAudio: ['pt-BR'] }, ALL],
  ['an older client', {}, ALL],
])(
  'when the time ends on a slow file %s, with no steps, waits for the one to download',
  async (_, body, withAnother) => {
    const first = await toDownload(useFixture(), ['torbox', 'real-debrid'])
    const waits = {
      status: 409,
      error: 'preparing',
      failures: { [idOf('a')]: 'file_stalled' },
    }
    expect(await first.device(body)).toMatchObject({ ...waits, ms: ALL })
    expect(first.box.fetched).toEqual(['b'])
    sequence.made++
    const mirrored = await toDownload(useFixture(), ['real-debrid', 'torbox'])
    expect(await mirrored.device(body)).toMatchObject({ ...waits, ms: ALL })
    expect(mirrored.asked).toContain('add b')
    // Also after another slow one, which left it out of the first files tried.
    sequence.made++
    const later = await toDownload(useFixture(), ['torbox', 'real-debrid'], {
      d: held,
    })
    later.silent.add('info d')
    expect(await later.device(body)).toMatchObject({
      status: 409,
      error: 'preparing',
      ms: withAnother,
    })
    expect(later.box.fetched).toEqual(['b'])
  },
)

test.each([
  ['the page of a TV and Cast', TV],
  ['an older client', {}],
])(
  'when the time ends on a slow file %s, with no steps, waits for the one of hers to download with one of another language ready',
  async (_, body) => {
    const { asked, box, device } = await toDownload(
      useFixture(),
      ['torbox', 'real-debrid'],
      {},
      { e: { ...english, held: true, quality: '720p' } },
    )
    const hers = { ...body, marksAudio: true, audio: 'pt-BR' }
    expect(await device(hers)).toMatchObject({
      status: 409,
      error: 'preparing',
    })
    expect(box.fetched).toEqual(['b'])
    expect(asked.filter((request) => request.endsWith(' e'))).toEqual([])
  },
)

/** A stepped play has another file of hers to ask for, and goes on to it as the share
 * of the slow one is over. */
const STEPS = [HALF, HALF + 3000, ALL, ALL]
test.each(ORDERS.map(([name, order], at) => [name, order, STEPS[at]] as const))(
  'the last copy of a picked quality slow with one key and refused by the other, %s: the play goes on to the one below',
  async (_, order, ms) => {
    const files = { a: { ...bothKeys, quality: '720p' }, b: held, c: sd }
    const { rd, silent, device } = await silentAndRefused(
      useFixture(),
      files,
      order,
    )
    const answer = await device(picks720)
    expect(answer).toMatchObject({
      status: 202,
      ms,
      advance: { fileId: idOf('a'), slow: true, remaining: 2 },
    })
    silent.clear()
    rd.hooks.clear()
    const next = { ...picks720, failedFiles: [idOf('a')] }
    expect(await device(next)).toMatchObject({ ms: 0, url: urlOf('c') })
  },
)

test.each([
  ['an older client', {}],
  ['the page of a TV and Cast', TV],
  ['them after another file', { ...TV, failedFiles: ['f'.repeat(64)] }],
])(
  'when the time ends on a slow file %s, with no steps, gets the one that is ready',
  async (_, body) => {
    const files = { d: held, a: bothKeys, c: lower }
    const { device } = await leftOver(useFixture(), files)
    expect(await device(body)).toMatchObject({
      ms: ALL,
      url: urlOf('c'),
      failures: { [idOf('d')]: 'file_stalled', [idOf('a')]: 'file_stalled' },
    })
  },
)

test('the files a client leaves out are left out of that request alone', async () => {
  const { device } = await casa(useFixture(), abc)
  const without = { ...stepped, failedFiles: [idOf('a'), idOf('b')] }
  expect(await device(without)).toMatchObject({ url: urlOf('c') })
  expect(await device(stepped)).toMatchObject({ url: urlOf('a') })
})

test('a client with no steps hears of every slow file, those of its last turn too', async () => {
  const other = { ...english, quality: '720p' }
  const files = { a: { ...lower }, c: sd, d: held, b: other }
  const { silent, device } = await casa(useFixture(), files)
  for (const letter of 'acd') silent.add('info ' + letter)
  const body = { ...HELD_720, marksAudio: true, audio: 'pt-BR' }
  const slow = (letter: string) => [idOf(letter), 'file_stalled']
  expect(await device(body)).toMatchObject({
    url: urlOf('b'),
    ms: ALL + 5000,
    failures: Object.fromEntries(['a', 'c', 'd'].map(slow)),
  })
})

// "Continua tentando o idioma que pediu até esgotar as opções" (#4669).
test.each([
  ['with every language', undefined],
  ['with "Só estes"', ['pt-BR', 'en']],
])(
  'a picked quality whose time ends with files of hers never tried has no other language, %s: the next request goes on with them',
  async (_, acceptedAudio) => {
    const hers = ['1', '2', '3', '4', 'a', 'c', 'd', 'e', 'f']
    const { silent, device } = await casa(useFixture(), {
      ...Object.fromEntries(hers.map((letter) => [letter, hd])),
      b: { ...english, quality: '720p' },
    })
    for (const letter of hers) silent.add('info ' + letter)
    const body = { ...HELD_720, marksAudio: true, audio: 'pt-BR' }
    const first = await device({ ...body, acceptedAudio })
    expect(first).toMatchObject({ status: 404, ms: 2 * ALL, left: true })
    expect(first).not.toHaveProperty('asks')
    const failedFiles = Object.keys(first.failures!)
    expect(failedFiles.length).toBeLessThan(hers.length)
    const next = await device({ ...body, acceptedAudio, failedFiles })
    expect(next).toMatchObject({ status: 200, url: urlOf('b') })
    expect(next).not.toHaveProperty('left')
    expect(new Set([...failedFiles, ...Object.keys(next.failures!)]).size).toBe(
      hers.length,
    )
  },
)

test.each(
  [['torbox'], ['torbox', 'real-debrid']].flatMap((services) =>
    ['pt-BR', 'en'].map((language) => ({ services, language })),
  ) as { services: DebridService[]; language: string }[],
)(
  'a picked quality whose time ends with ready files never tried starts no download of one in $language ($services)',
  async ({ services, language }) => {
    const hers = ['1', '2', '3', '4', 'a', 'c', 'd', 'e', 'f']
    const other = language === 'en' ? { name: english.name } : {}
    const { box, asked, silent, device } = await casa(
      useFixture(),
      {
        ...Object.fromEntries(hers.map((letter) => [letter, hd])),
        b: { ...other, quality: '720p', neverReady: true },
      },
      { services },
    )
    silent.add('torbox requestdl').add('info')
    const answer = await device({
      ...HELD_720,
      marksAudio: true,
      audio: 'pt-BR',
    })
    expect(answer).toMatchObject({
      status: 404,
      error: 'no_source',
      left: true,
    })
    expect(box.fetched).toEqual([])
    expect(asked.filter((name) => name.startsWith('add'))).toEqual([])
  },
)

test('the episode tap includes time before the resolver and repeated requests cannot extend it', async () => {
  const { silent, device } = await casa(useFixture(), { a: uhd, b: held })
  silent.add('info a')
  const play = { ...episode, play: 'test-episode-start' }
  // The HD plays once the silent 4K took its 3 s from the tap (#6240).
  expect(await device({ ...play, startupMs: 500 })).toMatchObject({
    ms: 2500,
    url: urlOf('b'),
  })
  expect(await device(play)).toMatchObject({ ms: 0, url: urlOf('b') })
})

test('a second provider can open the very same episode file when the first is silent', async () => {
  const { silent, device } = await casa(
    useFixture(),
    { a: { ...bothKeys, filename: 'a1.mkv' } },
    {
      services: ['real-debrid', 'torbox'],
    },
  )
  silent.add('info a')
  expect(await device(episode)).toMatchObject({
    status: 200,
    ms: 3000,
    fileId: idOf('a'),
  })
})

test('a neighboring episode yields immediately to the right file', async () => {
  const { device } = await casa(useFixture(), {
    a: { ...uhd, filenames: ['Series.S02E02.mkv'] },
    b: { ...held, filenames: ['Series.S02E01.mkv'] },
  })
  expect(await device(episode)).toMatchObject({ ms: 0, url: urlOf('b') })
})

// "Start a ready compatible 1080p without a grace period for pending 4K" (#6240).
// It was waited for until 8 s from the tap (#5852).
test.each([
  [2999, 'a', 2999],
  [3001, 'b', 3000],
  [7999, 'b', 3000],
  [8001, 'b', 3000],
] as const)(
  'a ready HD plays in an episode without waiting for a UHD that takes %i ms',
  async (delay, winner, ms) => {
    const { slow, device } = await casa(useFixture(), {
      a: uhd,
      b: held,
      c: lower,
    })
    slow.set('info a', delay)
    expect(await device(episode)).toMatchObject({ ms, url: urlOf(winner) })
  },
)

test.each([
  [7999, 'a', 7999],
  [8001, 'b', 8000],
] as const)(
  'episode UHD arriving at %i ms races a file below HD only until the deadline',
  async (delay, winner, ms) => {
    const { slow, device } = await casa(useFixture(), { a: uhd, b: lower })
    slow.set('info a', delay)
    expect(await device(episode)).toMatchObject({ ms, url: urlOf(winner) })
  },
)

test('an HD in another language still waits for a slow UHD that may be in hers', async () => {
  const { slow, device } = await casa(useFixture(), {
    a: { ...uhd, name: 'Film 2160p' },
    b: english,
  })
  slow.set('info a', 6000)
  expect(await device(episode)).toMatchObject({ ms: 6000, url: urlOf('a') })
})
