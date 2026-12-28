import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { episodeSkips, inCredits, skipAt } from './skip-markers.ts'

const markers = {
  recap: { start: 0, end: 8.5 },
  intro: { start: 10, end: 30 },
  credits: { start: 50, end: 60 },
}

void test('inside the recap or the intro, the button says which and jumps to its end', () => {
  assert.deepEqual(skipAt(markers, 0), { label: 'Pular resumo', to: 8.5 })
  assert.deepEqual(skipAt(markers, 12), { label: 'Pular abertura', to: 30 })
})

void test('outside them, and in the last half second of one, there is no button', () => {
  for (const time of [9, 29.6, 40, 52])
    assert.equal(skipAt(markers, time), undefined)
})

void test('an episode without markers never has a button', () => {
  assert.equal(skipAt(undefined, 12), undefined)
  assert.equal(skipAt({}, 12), undefined)
})

void test('the credits start where their marker does, and never without one', () => {
  assert.equal(inCredits(markers, 49.9), false)
  assert.equal(inCredits(markers, 50), true)
  assert.equal(inCredits(markers, 60), true)
  assert.equal(inCredits({ intro: markers.intro }, 59), false)
  assert.equal(inCredits(undefined, 59), false)
})

void test('what the Motor just heard comes before an older fingerprint, and after IntroDB', () => {
  const heard = (start: number, end: number) => ({
    start,
    end,
    source: 'fingerprint' as const,
  })
  const recap = { start: 0, end: 5, duration: 60, source: 'introdb' as const }
  const old = { recap, intro: heard(10, 30) }
  const fingerprint = { recap: heard(1, 4), intro: heard(12, 32) }
  assert.deepEqual(episodeSkips({ ...old, fingerprint }, 60), {
    recap,
    intro: heard(12, 32),
  })
  assert.deepEqual(episodeSkips(old, 60), old)
})

void test('chapters win, then matching AniSkip, IntroDB and the fingerprint per segment', async () => {
  const { chaptersOf } = await import('./skip-markers.ts')
  const { readChapters } = await import('./ass-track.ts')
  const { readFileSync } = await import('node:fs')
  const head = readFileSync(
    new URL('../../frontend/e2e/styled.mkv', import.meta.url),
  )
  const chapter = chaptersOf(
    (await readChapters({
      head,
      tail: head,
      url: '',
      size: head.length,
      fetcher: async () => {
        throw Error('network')
      },
    }))!,
  )
  const intro = { start: 1, end: 8, source: 'introdb' as const, duration: 12 }
  const timings = {
    intro,
    aniSkip: [
      {
        kind: 'intro' as const,
        start: 0,
        end: 6,
        duration: 12,
        source: 'aniskip' as const,
      },
    ],
    fingerprint: {
      intro: { start: 1, end: 5, source: 'fingerprint' as const },
    },
  }
  assert.deepEqual(episodeSkips({ ...timings, chapter }, 12)?.intro, {
    start: 0,
    end: 2,
    source: 'chapter',
  })
  assert.deepEqual(skipAt(episodeSkips(timings, 12), 1), {
    label: 'Pular abertura',
    to: 6,
    source: 'aniskip',
  })
  assert.equal(
    episodeSkips({ ...timings, aniSkip: [] }, 12)?.intro?.source,
    'introdb',
  )
  assert.equal(episodeSkips(timings, 16)?.intro?.source, 'fingerprint')
  assert.equal(
    episodeSkips({ intro: { start: 0, end: 4, source: 'introdb' } }, 12)?.intro,
    undefined,
  )
  assert.equal(episodeSkips(timings, 0)?.intro?.source, 'fingerprint')
})

void test('an indexed chapter in Portuguese, English or Japanese needs only its own range', async () => {
  const { chaptersOf } = await import('./skip-markers.ts')
  const { readChapters } = await import('./ass-track.ts')
  const el = (id: string, body: Buffer) =>
    Buffer.concat([
      Buffer.from(id, 'hex'),
      Buffer.from([128 + body.length]),
      body,
    ])
  for (const [label, kind] of [
    ['Abertura', 'intro'],
    ['Ending', 'credits'],
    ['前回までのあらすじ', 'recap'],
  ] as const) {
    const atom = el(
      'b6',
      Buffer.concat([
        el('91', Buffer.from([0])),
        el('92', Buffer.from('77359400', 'hex')),
        el('80', el('85', Buffer.from(label))),
      ]),
    )
    const payload = el('1043a770', el('45b9', atom))
    const seek = el(
      '114d9b74',
      el(
        '4dbb',
        Buffer.concat([
          el('53ab', Buffer.from('1043a770', 'hex')),
          el('53ac', Buffer.from([100])),
        ]),
      ),
    )
    const head = Buffer.concat([Buffer.from('18538067ff', 'hex'), seek])
    const size = 105 + payload.length
    const data = await readChapters({
      head,
      tail: Buffer.alloc(0),
      url: 'https://example.test/a',
      size,
      fetcher: async (_, init) => {
        assert.equal(
          new Headers(init?.headers).get('range'),
          'bytes=105-' + (size - 1),
        )
        return new Response(Uint8Array.from(payload), {
          status: 206,
          headers: { 'content-range': 'bytes 105-' + (size - 1) + '/' + size },
        })
      },
    })
    assert.deepEqual(chaptersOf(data!)?.[kind], {
      source: 'chapter',
      start: 0,
      end: 2,
    })
  }
})

void test('a scene after the ending is kept instead of starting the next episode', async () => {
  const { episodeSkips } = await import('./skip-markers.ts')
  const picked = episodeSkips(
    { chapter: { credits: { source: 'chapter', start: 80, end: 90 } } },
    100,
  )
  assert.equal(inCredits(picked, 85), false)
  assert.deepEqual(skipAt(picked, 85), {
    label: 'Pular encerramento',
    to: 90,
    source: 'chapter',
  })
})

void test('a chapter displaces the overlapping recap, not a safe lower priority recap', async () => {
  const { episodeSkips } = await import('./skip-markers.ts')
  const recap = { start: 0, end: 5, duration: 60, source: 'introdb' as const }
  const selected = episodeSkips(
    {
      chapter: { intro: { start: 5, end: 20, source: 'chapter' } },
      aniSkip: [
        { kind: 'recap', start: 0, end: 10, source: 'aniskip', duration: 60 },
      ],
      recap,
    },
    60,
  )
  assert.deepEqual(selected?.recap, recap)
})
