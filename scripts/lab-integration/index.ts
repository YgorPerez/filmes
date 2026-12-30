import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { verifyLibrary } from '../lab-library/index.ts'
import { labRecordings } from '../lab-recording/index.ts'
import {
  runRegression,
  type Measurement,
  type Trial,
} from '../lab-regression/index.ts'
import { sceneManifest, selectScenes } from '../lab-scenes/index.ts'
import {
  scheduleLab,
  type Evidence,
  type Scenario,
} from '../lab-schedule/index.ts'
import { audioControl, cache, controls, provision, inventory } from './media.ts'

function emit(event: string, data: object) {
  console.log(JSON.stringify({ event, ...data }))
}

export async function frontend(
  ticket: number,
  args: string[],
  extra: Record<string, string> = {},
) {
  const child = spawn('pnpm', ['--filter', 'frontend', ...args], {
    windowsHide: true,
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...process.env,
      FILMES_LAB_TICKET: String(ticket),
      FILMES_LAB_LIBRARY: cache,
      E2E_SPECS: 'lab-finder.e2e.ts',
      ...extra,
    },
  })
  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk
  })
  const [code] = await once(child, 'close')
  return { code, lines: output.split(/\r?\n/u) }
}

type Observation = {
  control: string
  phase: string
  result: string
  startupMs: number
  lastMs: number
  frames: number
  callbacks?: { gaps: number[] }
  stalls: number
  summary?: { removal: string | null; bytes: number }
  replay?: string
}

export function evaluateControl(
  rows: Observation[],
  control: string,
): Evidence {
  const group = rows.filter((row) => row.control === control)
  const find = (phase: string) => group.find((row) => row.phase === phase)
  const capture = find('capture')
  const plain = find('plain')
  const rerun = find('rerun')
  if (group.some((row) => row.result === 'budget' && row.phase !== 'capture'))
    return 'failed'
  if (!capture || !plain || !rerun || !find('live')) return 'incomplete'
  if (
    group.some(
      (row) =>
        row.stalls !== (control === 'clean' ? 0 : 1) ||
        !Number.isFinite(row.startupMs) ||
        !Number.isFinite(row.lastMs) ||
        !Number.isSafeInteger(row.frames) ||
        row.frames < 1,
    )
  )
    return 'incomplete'
  const delta = (key: 'startupMs' | 'lastMs') => ({
    overhead: capture[key] - plain[key],
    noise: Math.abs(rerun[key] - plain[key]),
  })
  const startup = delta('startupMs')
  const last = delta('lastMs')
  const intrusive =
    [startup, last].some((d) => Math.abs(d.overhead) > d.noise) ||
    capture.frames !== plain.frames
  emit('cost', { control, startup, last, intrusive })
  if (group.some((row) => row !== capture && row.result !== 'passed'))
    return 'incomplete'
  if (capture.result === 'playback') return intrusive ? 'incomplete' : 'failed'
  if (
    [plain, rerun].some(
      (row) => row.frames < 50 || row.callbacks?.gaps.length !== 0,
    )
  )
    return 'incomplete'
  if (capture.summary?.bytes !== 50 * (160 * 176 * 4 + 1)) return 'incomplete'
  const retained =
    control === 'clean'
      ? capture.result === 'passed' &&
        capture.summary.removal === 'success' &&
        !capture.replay
      : capture.result === 'source' &&
        capture.summary.removal === null &&
        capture.replay === 'source'
  return retained ? 'passed' : 'incomplete'
}

async function finder(ticket: number): Promise<Evidence> {
  const { lines, code } = await frontend(ticket, [
    'exec',
    'playwright',
    'test',
    '--project',
    'desktop',
    '--workers=1',
  ])
  const rows: Observation[] = []
  for (const line of lines) {
    const match = /^lab-(control|finder) (\{.*\})$/u.exec(line)
    if (!match) continue
    const data = JSON.parse(match[2])
    emit(match[1], data)
    if (match[1] === 'control') rows.push(data)
  }
  if (code !== 0) {
    emit('playwright-error', { code })
    return 'incomplete'
  }
  const results = controls.map((control) => evaluateControl(rows, control))
  return results.includes('failed')
    ? 'failed'
    : results.includes('incomplete')
      ? 'incomplete'
      : 'passed'
}

async function browser(ticket: number): Promise<Evidence> {
  const { lines, code } = await frontend(ticket, ['run', 'playback:browser'])
  const line = lines.find((line) => line.startsWith('{"version":'))
  if (!line || code !== 0) {
    emit('browser-error', { code })
    return 'incomplete'
  }
  const data = JSON.parse(line)
  const results = controls.map((control) => {
    const { observed, expected, calibration, sourceVerdict } = data[control]
    emit('browser', { control, observed, expected, calibration, sourceVerdict })
    return (
      observed === expected &&
      calibration === 'passed' &&
      sourceVerdict === (control === 'clean' ? 'passed' : 'failed')
    )
  })
  return results.every(Boolean) ? 'passed' : 'incomplete'
}

// Accept only consecutive observations from one paired session in execution order.
export async function regression(rows: (Trial & Measurement)[]) {
  let index = 0
  const result = await runRegression({
    host: rows[0]?.host ?? 'local',
    completeWindows: 1,
    async measure({ phase, build, pair }) {
      const row = rows[index++]
      return row?.phase === phase && row.build === build && row.pair === pair
        ? row
        : null
    },
  })
  emit('regression', result)
  return result.verdict === 'blocked'
    ? 'failed'
    : result.verdict === 'passed'
      ? 'passed'
      : 'incomplete'
}

function scenario(id: string, paths: string[], run: Scenario['run']): Scenario {
  return { id, paths, mandatory: true, run, correctedRetry: run }
}

async function main() {
  const [id, ...resolved] = process.argv.slice(2)
  const closed = resolved.map(Number)
  const ticket = Number(id)
  if (!Number.isSafeInteger(ticket) || ticket < 1 || closed.includes(ticket))
    throw new Error('ticket')
  const store = labRecordings()
  try {
    store.maintain(closed)
    emit('cleanup', {
      reports: store.summaries().filter((row) => closed.includes(row.ticket)),
    })
  } finally {
    store.close()
  }
  const start = performance.now()
  const { root, manifest } = provision()
  emit('provision', {
    ms: performance.now() - start,
    bytes: manifest.entries.reduce((sum, e) => sum + e.bytes, 0),
    prebuilt: !!process.env.E2E_BUILT,
  })
  const shared = ['frontend', 'packages/finder', 'scripts/lab-integration']
  const scenarios = [
    scenario(
      'library',
      [
        ...shared,
        'scripts/lab-video',
        'scripts/lab-audio',
        'scripts/lab-library',
      ],
      async () => {
        try {
          emit('library', inventory(manifest))
          return 'passed'
        } catch (error) {
          emit('library', {
            reason:
              (error as NodeJS.ErrnoException).code === 'ENOENT'
                ? 'missing'
                : 'invalid',
          })
          return 'incomplete'
        }
      },
    ),
    scenario('audio', [...shared, 'scripts/lab-audio'], async () => {
      const clean = audioControl(root, 'clean')
      const impaired = audioControl(root, 'impaired')
      emit('pcm', {
        clean: clean.verdict,
        impaired: impaired.failures,
        driftMs: impaired.driftMs,
      })
      return clean.verdict === 'passed' &&
        impaired.driftMs === 40 &&
        impaired.failures.includes('dropout')
        ? 'passed'
        : 'failed'
    }),
    scenario('scenes', [...shared, 'scripts/lab-scenes'], async () => {
      try {
        const directory = verifyLibrary(
          { version: 1, entries: sceneManifest },
          cache,
        )
        const entries = selectScenes(
          directory,
          sceneManifest.map((e) => e.id),
        )
        emit('scenes', {
          verified: entries.length,
          bytes: entries.reduce((sum, e) => sum + e.bytes, 0),
        })
        return 'passed'
      } catch (error) {
        emit('scenes', {
          reason:
            (error as NodeJS.ErrnoException).code === 'ENOENT'
              ? 'missing'
              : 'invalid',
        })
        return 'incomplete'
      }
    }),
    scenario('regression', [...shared, 'scripts/lab-regression'], async () => {
      const path = process.env.FILMES_LAB_PAIRS
      return regression(path ? JSON.parse(readFileSync(path, 'utf8')) : [])
    }),
    scenario(
      'finder',
      [
        ...shared,
        'scripts/lab-video',
        'scripts/lab-fidelity',
        'scripts/lab-recording',
        'scripts/lab-audio',
      ],
      () => finder(ticket),
    ),
    scenario(
      'browser',
      [...shared, 'scripts/lab-video', 'scripts/lab-audio'],
      () => browser(ticket),
    ),
  ]
  const clock = performance.now()
  const work = scheduleLab(
    scenarios,
    process.env.FILMES_LAB_CHANGED?.split('\n') ?? [],
    2,
    58000,
  )
  const first = await work.first
  const firstMs = performance.now() - clock
  emit('first', { firstMs, ...first })
  const done = await work.done
  emit('done', { elapsedMs: performance.now() - clock, ...done })
  process.exitCode =
    done.verdict === 'failed'
      ? 1
      : done.verdict === 'pending' || firstMs > 60000
        ? 2
        : 0
}

if (import.meta.main)
  void main().catch((error) => {
    const code = (error as NodeJS.ErrnoException).code
    emit('setup-error', {
      reason:
        code === 'ENOENT' ? 'missing-input-or-tool' : (code ?? 'invalid-input'),
    })
    process.exitCode = 2
  })
