import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import controls from './alignment-golden.json' with { type: 'json' }
import type { SourceDetail } from './source-details.ts'
import {
  BEHIND_MS,
  BELOW_ASKED,
  BELOW_READY,
  CandidatePace,
  CHANGES,
  ENOUGH_MS,
  FILES,
  FILM_LITTLE_MS,
  FilmFirst,
  FilmTime,
  FIRST_SHARE,
  FIRST_WINDOW_MS,
  KeptFile,
  LENGTH_SHARE,
  LIMIT_MS,
  lastsOther,
  nextDown,
  OPENS_MS,
  ofQuality,
  READY_MS,
  SlowFileWatch,
  WINDOW_MS,
} from './slow-file.ts'

// The cases the Android player reads too (SlowFileTest.kt): one rule for when a
// file is left for being slower than the film (#4998).
type Step = {
  foregroundMs?: number
  defer?: boolean
  gapMs?: number
  forMs: number
  rate: number
  paused?: boolean
  spared?: boolean
  reads?: boolean
  waits?: boolean
  full?: boolean
  needsProof?: boolean
}
type Timeline = {
  name: string
  foregroundMs?: number
  preparedMs?: number
  constrained?: boolean
  heldMs?: number
  leftMs?: number
  speed?: number
  steps: Step[]
}
const golden = JSON.parse(
  readFileSync(new URL('./slow-arrival-golden.json', import.meta.url), 'utf8'),
) as {
  windowMs: number
  readyMs: number
  enoughMs: number
  changes: number
  files: number
  limitMs: number
  behindMs: number
  belowReady: number
  belowAsked: number
  first: { littleMs: number; windowMs: number; share: number }
  lengthShare: number
  lengths: {
    name: string
    filmMs: number | null
    atMs: number
    lastsMs: number | null
    other: boolean
  }[]
  slow: (Timeline & { slowAtMs: number | null; warnings?: number[] })[]
  candidates: (Timeline & {
    verdict: string | null
    atMs?: number
    behindAtMs?: number
  })[]
  proofs: { now: number; held: number; seek?: boolean; needs: boolean }[]
  freshness: {
    now: number
    held: number
    left?: number
    seek?: boolean
    waits?: boolean
    keeps: boolean | null
  }[]
  filmFirst: (Timeline & {
    before: number
    waitsFromMs: number | null
    goesOnFromMs?: number
  })[]
  tries: (Timeline & {
    before: number
    afterMs?: number
    fits: boolean
    opens: boolean
    stopped?: boolean
  })[]
  places: {
    name: string
    playing: number | null
    voice: string | null
    files: SourceDetail[]
    same: number[]
    down: number | null
    lower: number[]
  }[]
  kept: {
    name: string
    file: string
    before: string[]
    fetchBefore?: string[]
    fetchNow?: string[]
    playing: string
    now: string[]
    stays: boolean
  }[]
}

const LOOK_MS = 500

/** The film of a case by its clock: `look` hears each look at it. */
function film(
  { heldMs = 0, leftMs, speed = 1, steps }: Timeline,
  plays: (step: Step) => boolean,
  look: (
    now: { ms: number; at: number; held: number; left?: number; speed: number },
    step: Step,
  ) => void,
  first = true,
) {
  let ms = 0
  let at = 0
  let held = heldMs
  const seen = () => ({
    ms,
    at,
    held,
    left: leftMs === undefined ? undefined : leftMs - at,
    speed,
  })
  if (first) look(seen(), steps[0]!)
  for (const step of steps)
    for (let passed = 0; passed < step.forMs; passed += LOOK_MS) {
      if (passed === 0) ms += step.gapMs ?? 0
      ms += LOOK_MS
      const came = step.rate * LOOK_MS
      const moved = plays(step) ? Math.min(LOOK_MS * speed, held + came) : 0
      at += moved
      held += came - moved
      look(seen(), step)
    }
}

void test('a file slower than the film is found before it runs dry', () => {
  assert.ok(golden.slow.length)
  for (const each of golden.slow) {
    const watch = new SlowFileWatch(each.constrained)
    if (each.preparedMs) watch.prepared(each.preparedMs)
    const warnings: number[] = []
    film(
      each,
      (step) => !step.paused,
      ({ ms, ...now }, step) => {
        const counts = !step.paused && !step.spared && step.reads !== false
        if (watch.slow(ms, now, counts, step.defer)) warnings.push(ms)
      },
    )
    assert.equal(warnings[0] ?? null, each.slowAtMs, each.name)
    if (each.warnings) assert.deepEqual(warnings, each.warnings, each.name)
  }
})

void test('the other file takes over only if it keeps up', () => {
  assert.ok(golden.candidates.length)
  for (const each of golden.candidates) {
    const pace = new CandidatePace()
    let said: [string, number] | null = null
    let behindAt: number | undefined
    film(
      each,
      () => false,
      ({ ms, held, speed }, { waits = false, full = false, foregroundMs }) => {
        pace.look(
          ms,
          held,
          { speed, waits, full },
          foregroundMs ?? each.foregroundMs,
        )
        if (pace.behind) behindAt ??= ms
        if (pace.keeps !== undefined)
          said ??= [pace.keeps ? 'keeps' : 'slow', ms]
      },
      false,
    )
    assert.deepEqual(said, each.verdict && [each.verdict, each.atMs], each.name)
    assert.equal(behindAt, each.behindAtMs, each.name)
  }
})

void test('only current progress qualifies the file while its picture opens', () => {
  const pace = new CandidatePace()
  for (const step of golden.freshness) {
    const { now, held, seek, waits = false, keeps, left } = step
    if (seek) pace.sent()
    pace.look(now, held, { speed: 1, waits, full: false })
    assert.equal(pace.keeps ?? null, keeps, String(now))
    if (left !== undefined) assert.equal(pace.left, left)
  }
})

void test('a file that arrives well needs to read until it proved itself', () => {
  const pace = new CandidatePace()
  for (const { now, held, seek, needs } of golden.proofs) {
    if (seek) pace.sent()
    pace.look(now, held, { speed: 1, waits: false, full: false })
    assert.equal(pace.needsProof, needs, String(now))
  }
})

void test('what a file held where it was sent is not what arrives', () => {
  const pace = new CandidatePace()
  const how = { speed: 1, waits: false, full: false }
  pace.look(0, 0, how)
  pace.sent()
  pace.look(500, 9000, how)
  assert.equal(pace.keeps, undefined)
})

void test('the film’s own reading comes first when little is held', () => {
  assert.ok(golden.filmFirst.length)
  for (const each of golden.filmFirst) {
    const first = new FilmFirst(each.before)
    let from: number | null = null
    let on: number | undefined
    film(
      each,
      () => true,
      ({ ms, at, held }, { needsProof }) => {
        first.look(ms, at, held, held === 0, needsProof)
        if (first.waits) from ??= ms
        else if (from !== null) on ??= ms
      },
    )
    assert.equal(from, each.waitsFromMs, each.name)
    assert.equal(on, each.goesOnFromMs, each.name)
  }
})

void test('the quality has another try only while the film lasts for it', () => {
  assert.ok(golden.tries.length)
  for (const each of golden.tries) {
    const time = new FilmTime(each.before)
    film(
      each,
      () => true,
      ({ ms, ...now }) => time.look(ms, now, now.held === 0),
    )
    assert.equal(time.fits(each.afterMs), each.fits, each.name)
    assert.equal(time.lasts(OPENS_MS), each.opens, each.name)
    assert.equal(time.stopped, each.stopped ?? false, each.name)
  }
})

void test('another file is of the same quality or the next one down, in her language', () => {
  assert.ok(golden.places.length)
  for (const { name, files, ...each } of golden.places) {
    const playing = each.playing ?? undefined
    const voice = each.voice ?? undefined
    const down = nextDown(files, playing, voice)
    const numbers = (height?: number) =>
      ofQuality(files, height, voice).map(({ next }) => next)
    assert.deepEqual(numbers(playing), each.same, name)
    assert.equal(down ?? null, each.down, name)
    assert.deepEqual(numbers(down), each.lower, name)
  }
})

void test('a file that stayed is looked at again once the list has another', () => {
  assert.ok(golden.kept.length)
  const files = (ids: string[], pending: string[] = []) =>
    ids.map((fileId) => ({
      fileId,
      ...(pending.includes(fileId) && { toFetch: true as const }),
    }))
  for (const {
    name,
    file,
    before,
    fetchBefore,
    playing,
    now,
    fetchNow,
    stays,
  } of golden.kept)
    assert.equal(
      new KeptFile(file, files(before, fetchBefore)).stays(
        playing,
        files(now, fetchNow),
      ),
      stays,
      name,
    )
})

void test('a file that is not as long as the film in play is not the film', () => {
  assert.ok(golden.lengths.length)
  for (const { name, filmMs, atMs, lastsMs, other } of golden.lengths)
    assert.equal(
      lastsOther(lastsMs ?? undefined, filmMs ?? undefined, atMs),
      other,
      name,
    )
})

void test('the numbers are the app’s', () => {
  assert.deepEqual(
    [
      WINDOW_MS,
      READY_MS,
      ENOUGH_MS,
      CHANGES,
      FILES,
      LIMIT_MS,
      BEHIND_MS,
      BELOW_READY,
      BELOW_ASKED,
    ],
    [
      golden.windowMs,
      golden.readyMs,
      golden.enoughMs,
      golden.changes,
      golden.files,
      golden.limitMs,
      golden.behindMs,
      golden.belowReady,
      golden.belowAsked,
    ],
  )
  assert.deepEqual(
    { littleMs: FILM_LITTLE_MS, windowMs: FIRST_WINDOW_MS, share: FIRST_SHARE },
    golden.first,
  )
  assert.equal(LENGTH_SHARE, golden.lengthShare)
})

const place = {
  atMs: 250,
  revision: 1,
  original: 'jpn',
  network: 'wifi',
  extraBytes: 0,
}

void test('a second file is aligned at the same scene with original sound and captions', () => {
  const pace = new CandidatePace()
  const preview = pace.preview(place)
  assert.equal(preview(place, controls.film, controls.aligned), 'aligned')
  assert.equal(preview(place, controls.aligned, controls.film), 'aligned')
})

void test('the same edition and duration can hide a different scene, sound or subtitle clock', () => {
  const preview = new CandidatePace().preview(place)
  for (const [file, reason] of [
    [controls.cut, 'scene'],
    [controls.audio, 'audio'],
    [controls.captions, 'captions'],
  ] as const) {
    assert.equal(preview(place, controls.film, file), reason)
  }
})

void test('only verified moving scenes, original samples and active cues qualify', () => {
  const preview = new CandidatePace().preview(place)
  const { film, aligned } = controls
  for (const change of [
    { edition: '' },
    { edition: 'extended' },
    { role: 'dub' },
    { role: 'commentary' },
    { language: 'eng' },
    { captions: null },
    { samples: [] },
    {
      samples: aligned.samples.map((frame) => ({ ...frame, ms: frame.ms + 1 })),
    },
  ])
    assert.notEqual(preview(place, film, { ...aligned, ...change }), 'aligned')
  for (const change of [
    { samples: [] },
    { samples: film.samples.slice(2) },
    {
      samples: film.samples.map((frame) => ({
        ...frame,
        pcm: '0'.repeat(128),
      })),
    },
    { captions: { language: 'pt-BR', cues: [] } },
  ])
    assert.notEqual(
      preview(place, { ...film, ...change }, { ...aligned, ...change }),
      'aligned',
    )
  assert.equal(
    preview(place, { ...film, captions: null }, { ...aligned, captions: null }),
    'aligned',
  )
})

void test('a seek or track change invalidates an outstanding preview, even back at the same time', () => {
  const pace = new CandidatePace()
  const preview = pace.preview(place)
  assert.equal(
    preview({ ...place, revision: 2 }, controls.film, controls.aligned),
    'stale',
  )
  pace.sent()
  assert.equal(preview(place, controls.film, controls.aligned), 'stale')
})

void test('a mobile comparison can use only bytes already held', () => {
  const pace = new CandidatePace()
  const mobile = { ...place, network: 'cellular' }
  assert.equal(
    pace.preview(mobile)(mobile, controls.film, controls.aligned),
    'aligned',
  )
  const download = { ...mobile, extraBytes: 1 }
  assert.equal(pace.canPreview(download), false)
  assert.equal(
    pace.preview(download)(place, controls.film, controls.aligned),
    'network',
  )
  assert.equal(
    pace.preview(place)(download, controls.film, controls.aligned),
    'network',
  )
})

void test('missing evidence cannot confirm an edition or an original track', () => {
  const preview = new CandidatePace().preview(place)
  assert.equal(preview(place, controls.film, null), 'unknown')
  assert.equal(preview(place, null, controls.aligned), 'unknown')
  const unknown = { ...place, original: 'unknown' }
  const file = { ...controls.film, language: 'unknown' }
  assert.equal(
    new CandidatePace().preview(unknown)(unknown, file, file),
    'audio',
  )
})

void test('preview needs timed sound and local motion on both sides of the switch', () => {
  const here = { ...place, atMs: 10000 }
  const preview = new CandidatePace().preview(here)
  function window(before: number, after: number) {
    const times = [10000 - before, 10000, 10000 + after]
    return {
      ...controls.film,
      captions: null,
      samples: controls.film.samples
        .slice(0, 3)
        .map((frame, i) => ({ ...frame, ms: times[i], audioMs: times[i] })),
    }
  }
  const local = window(250, 250)
  assert.equal(preview(here, local, local), 'aligned')
  for (const file of [window(251, 250), window(250, 251), window(9000, 9000)]) {
    assert.equal(preview(here, file, file), 'scene')
  }
  const unknown = {
    ...local,
    samples: local.samples.map((frame) => ({ ...frame, audioMs: null })),
  }
  assert.equal(preview(here, local, unknown), 'audio')
})

void test('a player that holds all it may shows a file that keeps up', () => {
  const look = (held: (ms: number) => number, left?: number) => {
    const watch = new SlowFileWatch()
    let said = false
    for (let ms = 0; ms <= 20000; ms += 500)
      said = watch.headroom(
        ms,
        { at: ms, held: held(ms), left, speed: 1, counts: true },
        'wifi',
        true,
      )
    return said
  }
  const rests = (ms: number) => 50000 - (ms % 4000)
  assert.equal(look(rests), true, 'It rests and fills up again')
  assert.equal(
    look((ms) => 50000 - ms / 2),
    false,
    'It goes down',
  )
  assert.equal(
    look(() => 20000),
    false,
    'That is little to hold',
  )
  assert.equal(look(rests, 50000), false, 'The film ends there')
})
