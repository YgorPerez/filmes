import childProcess from 'node:child_process'
import { homedir } from 'node:os'
import {
  answerProbes,
  watchClips,
  windowsChecks,
  cleanupService,
  cleanClips,
  resolveClip,
} from './playback-clips.ts'
import fs, { readdirSync, readFileSync } from 'node:fs'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import { join } from 'node:path'
import { onTestFinished, vi, expect, it } from 'vite-plus/test'
import {
  simulateSpeech,
  verifySpeech,
  type Fixture,
} from './playback-speech.ts'

const unusedWorker = {
  executable: 'unused',
  model: 'unused',
  vadModel: 'unused',
}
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
  await expect(verifySpeech(injected, unusedWorker)).rejects.toThrow(
    'invalid-lab-trial',
  )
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

function authorizedWindow(ready = true) {
  const home = tempFolder('speech')
  const wait = vi.spyOn(cleanupService, 'wait').mockImplementation(() => {
    answerProbes(home)
    return Promise.resolve()
  })
  onTestFinished(() => {
    wait.mockRestore()
  })
  const privacy = vi
    .spyOn(cleanupService, 'privateWindowsFolder')
    .mockReturnValue(true)
  const service = vi.spyOn(cleanupService, 'ready').mockImplementation(() => {
    if (ready && process.platform === 'win32')
      fs.mkdirSync(join(home, '.finder-lab-clips'), { recursive: true })
    return ready
  })
  onTestFinished(() => {
    service.mockRestore()
    privacy.mockRestore()
  })
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
  return {
    home,
    wait,
    authorized: true as const,
    role: 'primary' as const,
    offsetMs: 1,
    durationMs: 2,
  }
}

it('retains only the authorized failed interval outside the report', async () => {
  const permit = authorizedWindow()
  const pcm = new Int16Array(160000).fill(200).fill(42, 16, 48)
  const report = await simulateSpeech(
    fixture({ ...output, pcm }),
    () => ({ ...english, language: 'cs' }),
    undefined,
    permit,
  )
  const folder = join(permit.home, '.finder-lab-clips')
  const files = readdirSync(folder)
  expect(files).toHaveLength(1)
  expect(readFileSync(join(folder, files[0]))).toEqual(
    Buffer.from(pcm.slice(16, 48).buffer),
  )
  expect(JSON.stringify(report)).not.toContain(files[0])
})

async function inconclusive() {
  const permit = authorizedWindow()
  await simulateSpeech(fixture(output), () => null, undefined, permit)
  const folder = join(permit.home, '.finder-lab-clips')
  const [name] = readdirSync(folder)
  return { folder, name, home: permit.home }
}

it('resumes the original 72 hour deadline after restart', async () => {
  const { folder, home } = await inconclusive()
  vi.clearAllTimers()
  vi.advanceTimersByTime(72 * 3600000 - 1)
  cleanClips(home)
  expect(readdirSync(folder)).toHaveLength(1)
  vi.advanceTimersByTime(1)
  expect(readdirSync(folder)).toEqual([])
})

it('removes an expired interval on startup', async () => {
  const { folder, home } = await inconclusive()
  vi.clearAllTimers()
  vi.advanceTimersByTime(72 * 3600000)
  cleanClips(home)
  expect(readdirSync(folder)).toEqual([])
})

it('resolves a single local clip without accepting paths', async () => {
  const { folder, home, name } = await inconclusive()
  expect(resolveClip('../' + name, home)).toBe(false)
  expect(readdirSync(folder)).toEqual([name])
  expect(resolveClip(name, home)).toBe(true)
  expect(readdirSync(folder)).toEqual([])
})

it('remembers resolution through a failed delete and restart without leaking paths', async () => {
  const { folder, home, name } = await inconclusive()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const rename = vi.spyOn(fs, 'renameSync').mockImplementation(() => {
    throw Object.assign(new Error('private-sentinel'), { code: 'EBUSY' })
  })
  const remove = vi.spyOn(fs, 'unlinkSync').mockImplementationOnce(() => {
    throw Object.assign(new Error('private-sentinel'), { code: 'EBUSY' })
  })
  onTestFinished(() => {
    remove.mockRestore()
    rename.mockRestore()
    log.mockRestore()
  })
  expect(resolveClip(name, home)).toBe(false)
  expect(log.mock.calls).toEqual([['lab-clip', 'delete', 'EBUSY']])
  vi.clearAllTimers()
  cleanClips(home)
  expect(readdirSync(folder)).toEqual([])
})

it('skips successful, unauthorized, unbound and out-of-window samples', async () => {
  const permit = authorizedWindow()
  const trial = fixture(output)
  await simulateSpeech(trial, () => english, undefined, permit)
  await simulateSpeech(trial, () => null, undefined, {
    ...permit,
    authorized: false,
  })
  await simulateSpeech(
    fixture({ ...output, effective: { ...output.effective, route: 2 } }),
    () => null,
    undefined,
    permit,
  )
  await simulateSpeech(fixture(output, 'stale'), () => null, undefined, permit)
  await simulateSpeech(trial, () => null, undefined, {
    ...permit,
    offsetMs: 9999,
  })
  expect(readdirSync(permit.home)).toEqual([])
})

it('keeps only the separately authorized original control when it fails', async () => {
  const permit = authorizedWindow()
  const control = () => fixture(single)
  const trial = fixture({ ...output, pcm: null })
  const window = { ...permit, role: 'control' as const }
  await simulateSpeech(trial, () => english, control, window)
  expect(readdirSync(permit.home)).toEqual([])
  await simulateSpeech(trial, () => null, control, window)
  expect(readdirSync(join(permit.home, '.finder-lab-clips'))).toHaveLength(1)
})

it('refuses retention in production even with a lab permit', async () => {
  const permit = authorizedWindow()
  vi.stubEnv('NODE_ENV', 'production')
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  await simulateSpeech(fixture(output), () => null, undefined, permit)
  expect(readdirSync(permit.home)).toEqual([])
})

it('blocks the real lab before preparation in production', async () => {
  vi.stubEnv('NODE_ENV', 'production')
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const trial = {
    ...fixture(output),
    input: '',
    prepare: () => Promise.resolve(),
  }
  await expect(verifySpeech(trial, unusedWorker)).rejects.toThrow(
    'production-capture-disabled',
  )
})

it('retries expired clips after an inaccessible directory without renewing the deadline', async () => {
  const { folder, home } = await inconclusive()
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const scan = vi.spyOn(fs, 'readdirSync').mockImplementationOnce(() => {
    throw Object.assign(new Error('private-sentinel'), { code: 'EACCES' })
  })
  onTestFinished(() => {
    scan.mockRestore()
    log.mockRestore()
  })
  vi.advanceTimersByTime(72 * 3600000)
  expect(log.mock.calls).toEqual([['lab-clip', 'scan', 'EACCES']])
  expect(readdirSync(folder)).toHaveLength(1)
  vi.advanceTimersByTime(60000)
  expect(readdirSync(folder)).toEqual([])
  expect(cleanClips(home)).toBe(true)
})

it('refuses to write without independent cleanup', async () => {
  const permit = authorizedWindow(false)
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  onTestFinished(() => {
    log.mockRestore()
  })
  await simulateSpeech(fixture(output), () => null, undefined, permit)
  expect(readdirSync(permit.home)).toEqual([])
  expect(log.mock.calls).toEqual([['lab-clip', 'cleanup-unavailable']])
})

it.skipIf(process.platform === 'win32')(
  'retries cleanup after private permissions return',
  async () => {
    const { folder } = await inconclusive()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => {
      log.mockRestore()
    })
    fs.chmodSync(folder, 0o755)
    vi.advanceTimersByTime(72 * 3600000)
    expect(log.mock.calls).toEqual([['lab-clip', 'unsafe-folder']])
    expect(fs.statSync(folder).mode & 0o777).toBe(0o755)
    fs.chmodSync(folder, 0o700)
    vi.advanceTimersByTime(60000)
    expect(readdirSync(folder)).toEqual([])
  },
)

it('the boot service expires new clips without another lab run', async () => {
  const permit = authorizedWindow()
  watchClips(permit.home)
  await simulateSpeech(fixture(output), () => null, undefined, permit)
  vi.clearAllTimers()
  vi.advanceTimersByTime(71 * 3600000 + 3599000)
  watchClips(permit.home)
  const folder = join(permit.home, '.finder-lab-clips')
  expect(readdirSync(folder)).toHaveLength(1)
  vi.advanceTimersByTime(1000)
  expect(readdirSync(folder)).toEqual([])
})

it('the independent service discovers clips created after it starts', async () => {
  const permit = authorizedWindow()
  await simulateSpeech(fixture(output), () => null, undefined, permit)
  vi.clearAllTimers()
  const folder = join(permit.home, '.finder-lab-clips')
  const [name] = readdirSync(folder)
  const path = join(folder, name)
  const pcm = readFileSync(path)
  fs.unlinkSync(path)
  vi.advanceTimersByTime(72 * 3600000 - 61000)
  watchClips(permit.home)
  fs.writeFileSync(path, pcm, { mode: 0o600 })
  vi.advanceTimersByTime(60999)
  expect(readdirSync(folder)).toEqual([name])
  vi.advanceTimersByTime(1)
  expect(readdirSync(folder)).toEqual([])
})

const bootPermissions = new Map<
  string,
  { volume: string; options: string; retain: boolean }
>([
  [
    'clips-read-only',
    { volume: 'clips', options: 'defaults,ro', retain: false },
  ],
  ['clips-last-ro', { volume: 'clips', options: 'rw,ro', retain: false }],
  ['clips-last-rw', { volume: 'clips', options: 'ro,rw', retain: true }],
  ['clips-noexec', { volume: 'clips', options: 'rw,noexec', retain: true }],
  ['missing-clips-ro', { volume: 'parent', options: 'ro', retain: false }],
  [
    'missing-clips-defaults',
    { volume: 'parent', options: 'defaults', retain: true },
  ],
  ['node-user', { volume: 'node', options: 'defaults,user', retain: false }],
  ['node-users', { volume: 'node', options: 'defaults,users', retain: false }],
  ['node-last-user', { volume: 'node', options: 'exec,user', retain: false }],
  ['node-last-exec', { volume: 'node', options: 'users,exec', retain: true }],
  [
    'node-override-noexec',
    { volume: 'node', options: 'noexec,exec', retain: true },
  ],
  [
    'node-last-noexec',
    { volume: 'node', options: 'exec,noexec', retain: false },
  ],
  ['node-ro', { volume: 'node', options: 'ro,exec', retain: true }],
  [
    'node-ambiguous',
    { volume: 'node', options: 'user,defaults', retain: false },
  ],
  ['clips-unknown', { volume: 'clips', options: 'rw,unknown', retain: false }],
  ['root-read-only', { volume: 'root', options: 'ro', retain: false }],
  ['root-user', { volume: 'root', options: 'user', retain: false }],
])

// Every fixture uses the same executable and the unit contains %h, so
// printing the template once avoids starting Node for every mount case.
let printedUnit: string | undefined

it
  .skipIf(process.platform !== 'linux')
  .each([
    ...bootPermissions.keys(),
    'persistent',
    'disabled',
    'login-only',
    'wrong-command',
    'wrong-target',
    'runtime-drop-in',
    'missing-drop-ins',
    'runtime-fragment',
    'volatile-mount',
    'future-clips-ro',
    'future-clips-rw',
    'future-missing-clips',
    'future-node',
    'future-script-parent',
    'future-config',
    'future-wants',
    'future-link',
    'future-unit',
    'future-home',
    'future-neighbor',
    'future-duplicate',
    'future-unknown',
    'node-tmpfs',
    'script-tmpfs',
    'unit-tmpfs',
    'wants-tmpfs',
    'config-tmpfs',
    'different-source-separate-node',
    'noexec-separate-node',
    'optional-separate-node',
    'persistent-separate-script',
    'clips-tmpfs',
    'unknown-node-mount',
    'persistent-separate-node',
    'temporary-separate-node',
    'manual-script-mount',
    'indirect-link',
    'runtime-condition',
    'extra-directive',
    'duplicate-directive',
    'duplicate-section',
    'same-size-change',
  ])(
  'checks the Linux boot configuration before writing PCM (%s)',
  async (scenario) => {
    const home = tempFolder('speech')
    vi.stubEnv('HOME', home)
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    expect(homedir()).toBe(home)
    const script = join(home, '.local/lib/finder/playback-clips.ts')
    const config = join(home, '.config/systemd/user')
    const unit = 'finder-clip-cleanup.service'
    const wants = join(config, 'default.target.wants')
    const runtime = join(home, 'runtime')
    const clips = join(home, '.finder-lab-clips')
    const permissions = bootPermissions.get(scenario)
    if (permissions?.volume !== 'parent' && scenario !== 'future-missing-clips')
      fs.mkdirSync(clips, { mode: 0o700 })
    fs.mkdirSync(wants, { recursive: true })
    fs.mkdirSync(runtime)
    fs.mkdirSync(join(home, '.local/lib/finder'), { recursive: true })
    fs.copyFileSync(new URL('./playback-clips.ts', import.meta.url), script)
    const fragment = join(
      scenario === 'runtime-fragment' ? runtime : config,
      unit,
    )
    printedUnit ??= childProcess.execFileSync(
      process.execPath,
      [script, '--print-unit'],
      {
        encoding: 'utf8',
        windowsHide: true,
      },
    )
    const model = printedUnit
    let installed = model
    if (scenario === 'runtime-condition')
      installed = '[Unit]\nConditionPathExists=%t/finder-ready\n' + model
    if (scenario === 'extra-directive')
      installed = model.replace('[Service]', '[Service]\nProtectHome=read-only')
    if (scenario === 'duplicate-directive')
      installed = model.replace('Restart=always', 'Restart=no\nRestart=always')
    if (scenario === 'duplicate-section')
      installed = model + '[Install]\nWantedBy=other.target\n'
    if (scenario === 'same-size-change')
      installed = model.replace('default.target', 'another.target')
    fs.writeFileSync(fragment, installed)
    fs.symlinkSync(fragment, join(runtime, 'alias'))
    fs.symlinkSync(
      scenario === 'indirect-link' ? join(runtime, 'alias') : fragment,
      join(wants, unit),
    )
    const state = [
      'MainPID=456',
      'ActiveState=active',
      'UnitFileState=' + (scenario === 'disabled' ? 'disabled' : 'enabled'),
      'Restart=always',
      'NeedDaemonReload=no',
      'WantedBy=' +
        (scenario === 'wrong-target' ? 'other.target' : 'default.target'),
      'FragmentPath=' + fragment,
    ]
    if (scenario !== 'missing-drop-ins')
      state.push(
        'DropInPaths=' +
          (scenario === 'runtime-drop-in'
            ? '/run/user/123/systemd/user/finder-clip-cleanup.service.d/override.conf'
            : ''),
      )
    const executable =
      scenario === 'wrong-command' ? '/usr/bin/sleep' : process.execPath
    const future = new Map([
      ['future-clips-ro', clips],
      ['future-clips-rw', clips],
      ['future-missing-clips', clips],
      ['future-node', join(process.execPath, '..')],
      ['future-script-parent', join(home, '.local')],
      ['future-config', config],
      ['future-wants', wants],
      ['future-link', join(wants, unit)],
      ['future-unit', fragment],
      ['future-home', home],
      ['future-neighbor', clips + '-other'],
      ['future-duplicate', '/'],
    ]).get(scenario)
    let separate: string | undefined
    if (permissions?.volume === 'clips') separate = clips
    if (permissions?.volume === 'parent') separate = home
    if (permissions?.volume === 'node' || scenario.endsWith('separate-node'))
      separate = join(process.execPath, '..')
    if (
      ['manual-script-mount', 'persistent-separate-script'].includes(scenario)
    )
      separate = join(script, '..')
    const query = vi
      .spyOn(childProcess, 'execFileSync')
      .mockImplementation((command, args) => {
        if (command === 'loginctl')
          return scenario === 'login-only' ? 'Linger=no' : 'Linger=yes'
        if (command === 'systemctl') return state.join('\n')
        if (command === 'findmnt' && Array.isArray(args)) {
          const path = args.at(-1)
          const temporary = new Map([
            ['volatile-mount', home],
            ['node-tmpfs', process.execPath],
            ['script-tmpfs', script],
            ['unit-tmpfs', fragment],
            ['wants-tmpfs', wants],
            ['config-tmpfs', config],
            ['clips-tmpfs', clips],
          ]).get(scenario)
          const fstype = path === temporary ? 'tmpfs' : 'ext4'
          if (args.includes('--fstab') && args.includes('--list')) {
            if (scenario === 'future-unknown') return '{}'
            const filesystems = [
              { target: '/', fstype: 'ext4' },
              { target: 'none', fstype: 'swap' },
            ]
            if (future) filesystems.push({ target: future, fstype: 'ext4' })
            if (separate && scenario !== 'temporary-separate-node')
              filesystems.push({ target: separate, fstype: 'xfs' })
            return JSON.stringify({ filesystems })
          }
          if (args.includes('--fstab') && path === future && future !== '/')
            return JSON.stringify({
              filesystems: [
                {
                  target: future,
                  source: '/dev/test3',
                  fstype: 'ext4',
                  options: scenario === 'future-clips-ro' ? 'ro' : 'rw',
                },
              ],
            })
          if (args.includes('--fstab') && path === '/')
            return JSON.stringify({
              filesystems: [
                {
                  target: '/',
                  source: '/dev/test1',
                  fstype: 'ext4',
                  options:
                    permissions?.volume === 'root'
                      ? permissions.options
                      : 'defaults',
                },
              ],
            })
          if (args.includes('--fstab'))
            return JSON.stringify({
              filesystems:
                scenario === 'temporary-separate-node'
                  ? []
                  : [
                      {
                        target: path,
                        source:
                          scenario === 'different-source-separate-node'
                            ? '/dev/test3'
                            : '/dev/test2',
                        fstype: 'xfs',
                        options:
                          permissions?.options ??
                          new Map([
                            ['manual-script-mount', 'rw,noauto'],
                            ['optional-separate-node', 'nofail'],
                            ['noexec-separate-node', 'rw,noexec'],
                          ]).get(scenario) ??
                          'defaults',
                      },
                    ],
            })
          if (scenario === 'unknown-node-mount' && path === process.execPath)
            return '{"filesystems":[]}'
          return JSON.stringify({
            filesystems: [
              separate && (path === separate || path.startsWith(separate + '/'))
                ? {
                    target: separate,
                    source: '/dev/test2',
                    fstype: 'xfs',
                    fsroot: '/',
                  }
                : { target: '/', source: '/dev/test1', fstype, fsroot: '/' },
            ],
          })
        }
        if (command === 'busctl')
          return JSON.stringify({
            type: 'a(sasbttttuii)',
            data: [
              [
                executable,
                [executable, script, '--watch', home],
                false,
                0,
                0,
                0,
                0,
                456,
                0,
                0,
              ],
            ],
          })
        throw new Error('unexpected-command')
      })
    const wait = vi.spyOn(cleanupService, 'wait').mockImplementation(() => {
      answerProbes(home)
      return Promise.resolve()
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const read = vi
      .spyOn(fs, 'readFileSync')
      .mockReturnValueOnce(
        [process.execPath, script, '--watch', home, ''].join('\0'),
      )
    try {
      await simulateSpeech(fixture(output), () => null, undefined, {
        home,
        authorized: true,
        role: 'primary',
        offsetMs: 1,
        durationMs: 2,
      })
      const folder = join(home, '.finder-lab-clips')
      const files = fs.existsSync(folder) ? readdirSync(folder) : []
      const persistent =
        permissions?.retain ??
        [
          'persistent',
          'persistent-separate-node',
          'persistent-separate-script',
          'future-neighbor',
        ].includes(scenario)
      const clip = expect.stringMatching(/\.pcm$/)
      expect(files).toEqual(persistent ? [clip] : [])
      expect(log.mock.calls).toEqual(
        persistent ? [] : [['lab-clip', 'cleanup-unavailable']],
      )
      expect(query).toHaveBeenCalledWith(
        'systemctl',
        expect.arrayContaining([
          '--all',
          expect.stringContaining('DropInPaths'),
        ]),
        expect.anything(),
      )
    } finally {
      read.mockRestore()
      log.mockRestore()
      wait.mockRestore()
      query.mockRestore()
    }
  },
)

const windows = {
  local: true,
  owner: true,
  protectedAcl: true,
  limitedAccess: true,
  inheritable: true,
  enabled: true,
  sameUser: true,
  state: 4,
  logon: 2,
  runLevel: 0,
  nextSeconds: 30,
  action: true,
  recurring: true,
  unrestricted: true,
}

it.each([
  ...Object.keys(windows).map((key) => ({
    key,
    value: false as boolean | number,
  })),
  { key: 'state', value: 3 },
  { key: 'logon', value: 3 },
  { key: 'runLevel', value: 1 },
  { key: 'nextSeconds', value: 0 },
  { key: 'nextSeconds', value: 121 },
])('refuses Windows retention for $key = $value', ({ key, value }) => {
  const query = vi
    .spyOn(childProcess, 'execFileSync')
    .mockReturnValue(JSON.stringify({ ...windows, [key]: value }))
  try {
    expect(windowsChecks('task')).toBe(false)
  } finally {
    query.mockRestore()
  }
})

it('checks the Windows task silently and keeps cleanup independent of task state', () => {
  const query = vi
    .spyOn(childProcess, 'execFileSync')
    .mockReturnValueOnce(JSON.stringify(windows))
    .mockReturnValueOnce(JSON.stringify({ ...windows, state: 3 }))
    .mockReturnValueOnce('{}')
  try {
    expect(windowsChecks('task')).toBe(true)
    expect(windowsChecks('folder')).toBe(true)
    expect(windowsChecks('folder')).toBe(false)
    expect(query).toHaveBeenCalledWith(
      expect.stringMatching(/powershell\.exe$/i),
      expect.arrayContaining([
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
      ]),
      expect.objectContaining({
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    )
  } finally {
    query.mockRestore()
  }
})

it('redacts scheduler failures and refuses Windows persistence', () => {
  const query = vi
    .spyOn(childProcess, 'execFileSync')
    .mockImplementation(() => {
      throw Object.assign(new Error('private-sentinel'), { code: 'ETIMEDOUT' })
    })
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(windowsChecks('task')).toBe(false)
    expect(log.mock.calls).toEqual([['lab-clip', 'windows-check', 'ETIMEDOUT']])
  } finally {
    query.mockRestore()
    log.mockRestore()
  }
})

it.each(['read-only', 'stale', 'silent'])(
  'does not persist PCM with a %s watcher',
  async (condition) => {
    const permit = authorizedWindow()
    const folder = join(permit.home, '.finder-lab-clips')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => {
      log.mockRestore()
    })
    if (condition === 'read-only') {
      const unlink = vi.spyOn(fs, 'unlinkSync').mockImplementation(() => {
        throw Object.assign(new Error('private'), { code: 'EROFS' })
      })
      onTestFinished(() => {
        unlink.mockRestore()
      })
    }
    if (condition === 'silent') permit.wait.mockResolvedValue()
    if (condition === 'stale')
      permit.wait.mockImplementation(() => {
        answerProbes(permit.home)
        const ack = readdirSync(folder).find((name) => name.endsWith('.ack'))
        if (ack) fs.writeFileSync(join(folder, ack), 'old')
        return Promise.resolve()
      })
    const result = simulateSpeech(
      fixture(output),
      () => null,
      undefined,
      permit,
    )
    await vi.advanceTimersByTimeAsync(20000)
    expect((await result).primary.verdict).toBe('inconclusive')
    expect(readdirSync(folder).some((name) => name.includes('.pcm'))).toBe(
      false,
    )
    expect(JSON.stringify(log.mock.calls)).not.toContain(permit.home)
  },
)
