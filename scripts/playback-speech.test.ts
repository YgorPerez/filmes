import { expect, it } from 'vite-plus/test'
import {
  simulateSpeech,
  verifySpeech,
  type Fixture,
} from './playback-speech.ts'

const path = { route: 1, file: 1 }
type Output = {
  advertised: (string | null)[]
  requested: { route: number; file: number | null; original: string }
  effective: { route: number; file: number | null; track: number | null }
  decodedBytes: number
  startMs: number
  pcm: Int16Array | null
}

function fixture(
  { pcm, ...observations }: Output,
  foreign?: 'control' | 'stale',
): Fixture {
  return {
    seconds: 10,
    intent: {
      requested: observations.requested,
      advertised: observations.advertised,
    },
    element: {
      evaluate(_capture, request) {
        return Promise.resolve({
          ...observations,
          window: {
            revision: 0,
            role: foreign === 'control' ? 'control' : request.role,
            run: foreign === 'stale' ? 'another-run' : request.run,
            pcm: pcm && Array.from(pcm),
          },
        })
      },
    },
  }
}

const output: Output = {
  advertised: [null, 'en'],
  requested: { ...path, original: 'en' },
  effective: { ...path, track: null },
  decodedBytes: 24000,
  startMs: 600000,
  pcm: new Int16Array(160000).fill(30),
}
const english = {
  language: 'en',
  probability: 0.97,
  segments: 3,
  speechMs: 5500,
}

it('reports conflicting speech even when tags and the selected track agree', async () => {
  const result = await simulateSpeech(
    fixture({ ...output, effective: { ...path, track: 1 } }),
    () => ({ ...english, language: 'cs' }),
  )
  expect(result.primary).toMatchObject({
    advertised: [null, 'en'],
    requested: { original: 'en' },
    effective: { track: 1 },
    decodedBytes: 24000,
    speech: { language: 'cs' },
    verdict: 'mismatch',
  })
  expect(JSON.stringify(result)).not.toContain('pcm')
})

it.each([
  { ...english, segments: 0, speechMs: 0 },
  { ...english, segments: 1 },
  { ...english, speechMs: 250 },
  { ...english, probability: 0.5 },
  { ...english, speechMs: 12000 },
  null,
])(
  'requires sufficient dialogue on the measured output (%j)',
  async (speech) => {
    expect(
      (await simulateSpeech(fixture(output), () => speech)).primary.verdict,
    ).toBe('inconclusive')
  },
)

const single = {
  ...output,
  advertised: ['en'],
  requested: { route: 2, file: null, original: 'en' },
  effective: { route: 2, file: null, track: 0 },
}

it('keeps the E05 control separate when Chrome cannot capture the requested route', async () => {
  const result = await simulateSpeech(
    fixture({ ...output, pcm: null }),
    () => english,
    () => Promise.resolve(fixture(single)),
  )
  expect(result.primary).toMatchObject({
    verdict: 'inconclusive',
    reason: 'unsupported-capture',
    route: 'same',
    file: 'same',
    speech: null,
  })
  expect(result.control).toMatchObject({
    verdict: 'confirmed',
    route: 'same',
    file: 'unknown',
    effective: { route: 2, track: 0 },
  })
})

it('checks output first and never replaces a mismatch with a control', async () => {
  const result = await simulateSpeech(
    fixture(output),
    () => ({ ...english, language: 'cs' }),
    () => {
      throw new Error('unexpected control')
    },
  )
  expect(result.control).toBeNull()
})

it.each([
  { ...single, advertised: ['cs', 'en'] },
  { ...single, advertised: ['cs'] },
  { ...single, effective: { ...single.effective, track: 1 } },
  { ...single, requested: { ...single.requested, original: 'cs' } },
])('rejects an invalid original-only control', async (control) => {
  expect(
    (
      await simulateSpeech(
        fixture({ ...output, pcm: null }),
        () => english,
        () => fixture(control),
      )
    ).control,
  ).toBeNull()
})

it.each(['route', 'file'] as const)(
  'does not credit a changed %s to the original path',
  async (key) => {
    const switched = { ...output, effective: { ...output.effective, [key]: 2 } }
    expect(
      (await simulateSpeech(fixture(switched), () => english)).primary,
    ).toMatchObject({
      [key]: 'changed',
      verdict: 'inconclusive',
      speech: english,
    })
  },
)

it('treats silence as missing dialogue even with a confident language guess', async () => {
  const silent = { ...output, pcm: new Int16Array(160000) }
  expect(
    (await simulateSpeech(fixture(silent), () => english)).primary,
  ).toMatchObject({
    verdict: 'inconclusive',
    reason: 'silence',
    speech: null,
  })
})

it('keeps the track unknown when the output establishes English', async () => {
  expect(
    (await simulateSpeech(fixture(output), () => english)).primary,
  ).toMatchObject({
    verdict: 'confirmed',
    effective: { track: null },
    durationMs: 10000,
  })
})

it('exports only the diagnostic fields even when the harness holds private data', async () => {
  const trial = {
    ...output,
    url: 'private',
    effective: { ...output.effective, name: 'private' },
  }
  const result = await simulateSpeech(fixture(trial), () => ({
    ...english,
    transcript: 'private',
  }))
  expect(JSON.stringify(result)).not.toContain('private')
})
it('rejects a control on the effective route after a switch', async () => {
  const switched = { ...output, effective: { ...output.effective, route: 2 } }
  const result = await simulateSpeech(
    fixture(switched),
    () => english,
    () => fixture(single),
  )
  expect(result.control).toBeNull()
})

it.each(['control', 'stale'] as const)(
  'rejects %s PCM paired with natural observations',
  async (foreign) => {
    const result = await simulateSpeech(fixture(output, foreign), () => english)
    expect(result.primary).toMatchObject({
      verdict: 'inconclusive',
      speech: null,
    })
  },
)

it('allows a third route after a switch', async () => {
  const switched = { ...output, effective: { ...output.effective, route: 3 } }
  const result = await simulateSpeech(
    fixture(switched),
    () => english,
    () => fixture(single),
  )
  expect(result.primary.verdict).toBe('inconclusive')
  expect(result.control?.verdict).toBe('confirmed')
})

it('rejects an evaluator replaying saved PCM with the fresh run identifier', async () => {
  const replay = fixture(output)
  const simulated = await simulateSpeech(replay, () => english)
  expect(simulated.source).toBe('synthetic')
  expect(simulated.primary.verdict).toBe('confirmed')
  const injected = { ...replay, input: '', prepare: () => Promise.resolve() }
  await expect(
    verifySpeech(injected, { python: 'unused', modelCache: 'unused' }),
  ).rejects.toThrow('invalid-lab-trial')
})

it.each([undefined, -1, 1.5, NaN, Infinity, 'private'])(
  'rejects matching invalid identifiers (%s)',
  async (value) => {
    for (const key of ['file', 'route']) {
      const bad = {
        ...output,
        requested: { ...output.requested, [key]: value },
        effective: { ...output.effective, [key]: value },
      }
      const report = await simulateSpeech(fixture(bad), () => english)
      expect(report.primary.verdict).toBe('inconclusive')
      expect(JSON.stringify(report)).not.toContain('private')
    }
  },
)

it.each([undefined, -1, 1.5, NaN])(
  'requires a valid playback revision (%s)',
  async (revision) => {
    const trial = fixture(output)
    const invalid: Fixture = {
      seconds: 10,
      intent: trial.intent,
      element: {
        async evaluate(fn, request) {
          const data = await trial.element.evaluate(fn, request)
          Object.assign(data.window, { revision })
          return data
        },
      },
    }
    const result = await simulateSpeech(
      invalid,
      () => english,
      () => fixture(single),
    )
    expect(result.primary).toMatchObject({
      verdict: 'inconclusive',
      speech: null,
    })
    expect(result.control?.verdict).toBe('confirmed')
  },
)

it.each(['preparation-failed', 'locator-failed'] as const)(
  'retains the request and tries a separate control on %s',
  async (failure) => {
    const trial = fixture({ ...output, pcm: null })
    const failed: Fixture = {
      seconds: 10,
      intent: trial.intent,
      element: {
        async evaluate(fn, request) {
          const data = await trial.element.evaluate(fn, request)
          return { ...data, failure }
        },
      },
    }
    const report = await simulateSpeech(
      failed,
      () => english,
      () => fixture(single),
    )
    expect(report.primary).toMatchObject({
      verdict: 'inconclusive',
      reason: failure,
      requested: output.requested,
    })
    expect(report.control?.verdict).toBe('confirmed')
  },
)

it.each<[string, Record<string, unknown> | null]>([
  ['missing', null],
  ['wrong role', { role: 'control' }],
  ['used', { used: true }],
  ['other element', { element: {} }],
  ['missing revision', { revision: undefined }],
  ['missing request', { requested: undefined }],
  [
    'different route and file',
    {
      requested: { route: 3, file: 3, original: 'en' },
      effective: { route: 3, file: 3, track: 0 },
    },
  ],
  ['different file', { requested: { ...output.requested, file: 3 } }],
  ['different route', { requested: { ...output.requested, route: 3 } }],
  [
    'different language',
    { requested: { ...output.requested, original: 'cs' } },
  ],
  [
    'malformed language',
    { requested: { ...output.requested, original: ['en'] } },
  ],
])(
  'preserves intent and runs the control for a %s binding',
  async (_, changes) => {
    const media = {} as Element
    if (changes)
      Object.assign(media, {
        labPlayback: {
          ...output,
          element: media,
          role: 'primary',
          revision: 0,
          ...changes,
        },
      })
    const trial: Fixture = {
      seconds: 10,
      intent: { requested: output.requested, advertised: output.advertised },
      element: {
        evaluate(capture, request) {
          return capture(media, request)
        },
      },
    }
    const result = await simulateSpeech(
      trial,
      () => english,
      () => fixture(single),
    )
    expect(result.primary).toMatchObject({
      requested: output.requested,
      advertised: output.advertised,
      reason: 'binding-failed',
      verdict: 'inconclusive',
      speech: null,
    })
    expect(result.control?.verdict).toBe('confirmed')
  },
)

it.each([
  { original: undefined, expected: null },
  { original: '', expected: null },
  { original: 'private', expected: null },
  { original: 'cs', expected: null },
  { original: 'en', expected: 'confirmed' },
])(
  'requires independent primary language $original for an English control',
  async ({ original, expected }) => {
    const trial: Fixture = {
      seconds: 10,
      intent:
        original === undefined
          ? undefined
          : { requested: { ...path, original }, advertised: ['en'] },
      element: {
        evaluate(capture, request) {
          return capture({} as Element, request)
        },
      },
    }
    const report = await simulateSpeech(
      trial,
      () => english,
      () => fixture(single),
    )
    expect(report.primary).toMatchObject({
      verdict: 'inconclusive',
      reason: 'binding-failed',
    })
    expect(report.control?.verdict ?? null).toBe(expected)
    expect(JSON.stringify(report)).not.toContain('private')
  },
)

it.each(['throw', 'reject', 'capture', 'recognition'])(
  'preserves primary evidence and redacts control errors on %s',
  async (stage) => {
    const primary = fixture({ ...output, pcm: null })
    const baseline = await simulateSpeech(primary, () => english)
    const fail = (): never => {
      throw new Error('private-sentinel')
    }
    const report = await simulateSpeech(
      primary,
      stage === 'recognition' ? fail : () => english,
      () => {
        if (stage === 'throw') return fail()
        if (stage === 'reject')
          return Promise.reject(new Error('private-sentinel'))
        if (stage === 'capture')
          return { seconds: 10, element: { evaluate: fail } }
        return fixture(single)
      },
    )
    expect(report.primary).toEqual(baseline.primary)
    expect(report.control).toMatchObject({
      verdict: 'inconclusive',
      reason: 'control-failed',
      speech: null,
    })
    expect(JSON.stringify(report)).not.toContain('private-sentinel')
  },
)
