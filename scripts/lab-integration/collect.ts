import { stripVTControlCharacters } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  openSync,
  readFileSync,
  readdirSync,
  statSync,
  writeSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import {
  runRegression,
  type Trial,
  type Measurement,
} from '../lab-regression/index.ts'
import { frontend } from './index.ts'

function hashFiles(root: string, paths: string[]) {
  const hash = createHash('sha256')
  for (const path of paths.sort()) {
    const data = readFileSync(join(root, path))
    hash.update(JSON.stringify([path, data.length])).update(data)
  }
  return hash.digest('hex')
}

export function buildDigest(output: string) {
  if (!statSync(join(output, 'server/index.mjs')).isFile())
    throw new Error('missing-server')
  const files = ['server', 'public'].flatMap((dir) =>
    readdirSync(join(output, dir), { recursive: true, encoding: 'utf8' })
      .map((name) => join(dir, name))
      .filter((name) => statSync(join(output, name)).isFile()),
  )
  return hashFiles(output, files)
}

type Sample = Omit<Measurement, 'host'>
type Mode = 'smoke' | 'full'
export async function collect(
  mode: Mode,
  base: string,
  candidate: string,
  measure: (trial: Trial) => Promise<Sample>,
  save: (
    row: Trial & Measurement & { buildId: string; mediaId: string; mode: Mode },
  ) => void,
) {
  if (mode === 'full' && base === candidate) throw new Error('identical-builds')
  const host = randomUUID()
  const mediaDigest = () =>
    hashFiles(join(import.meta.dirname, '../../frontend/e2e/fixture-hls'), [
      'init.mp4',
      'segment0.m4s',
    ])
  const mediaId = mediaDigest()
  async function read(trial: Trial) {
    const sample = await measure(trial)
    if (mediaDigest() !== mediaId) throw new Error('changed-media')
    const row = {
      ...sample,
      ...trial,
      host,
      mode,
      mediaId,
      buildId: trial.build === 'base' ? base : candidate,
    }
    save(row)
    return row
  }
  if (mode === 'smoke') {
    for (const build of ['base', 'candidate'] as const)
      await read({ pair: 1, phase: 'capture', build })
    return { verdict: 'pending', reason: 'short-window' }
  }
  return runRegression({ host, completeWindows: 1, measure: read })
}

const observationReasons = [
  'media-observation',
  'resource-gap',
  'network-gap',
  'memory-sample',
  'TimeoutError',
]

function isObservationReason(reason: string) {
  return (
    observationReasons.includes(reason) ||
    /^resource-(?:missing|interval):[0-9]{1,6}ms$/u.test(reason)
  )
}

export function observationFailure(lines: string[]) {
  for (const line of lines) {
    const message = stripVTControlCharacters(line).trim()
    if (message.startsWith('TimeoutError:')) return 'TimeoutError'
    if (message.startsWith('Error: ')) {
      const reason = message.slice(7)
      return isObservationReason(reason) ? reason : 'observation'
    }
  }
  return 'observation'
}

async function main() {
  const [mode, id, basePath, candidatePath] = process.argv.slice(2)
  const ticket = Number(id)
  const destination = process.env.FILMES_LAB_PAIRS
  if (
    process.platform !== 'linux' ||
    !destination ||
    !Number.isSafeInteger(ticket) ||
    ticket < 1 ||
    !basePath ||
    !candidatePath ||
    (mode !== 'full' && mode !== 'smoke')
  )
    throw new Error('arguments')
  const outputs = { base: resolve(basePath), candidate: resolve(candidatePath) }
  const hashes = {
    base: buildDigest(outputs.base),
    candidate: buildDigest(outputs.candidate),
  }
  const fd = openSync(destination, 'wx', 0o600)
  let count = 0
  try {
    writeSync(fd, '[]')
    const report = await collect(
      mode,
      hashes.base,
      hashes.candidate,
      async ({ build, phase }) => {
        const output = outputs[build]
        const check = () => {
          if (buildDigest(output) !== hashes[build])
            throw new Error('changed-build')
        }
        check()
        const { code, lines } = await frontend(
          ticket,
          [
            'exec',
            'playwright',
            'test',
            '--project',
            'desktop',
            '--workers=1',
            '--grep',
            'paired.web.observation',
          ],
          {
            FILMES_LAB_TICKET: '',
            E2E_BUILT: '1',
            FILMES_PAIR_OUTPUT: output,
            FILMES_PAIR_MODE: mode,
            FILMES_PAIR_TICKET: String(ticket),
            FILMES_PAIR_PHASE: phase,
          },
        )
        check()
        const line = lines.find((value) => value.startsWith('lab-pair '))
        if (code !== 0 || !line) throw new Error(observationFailure(lines))
        return JSON.parse(line.slice(9))
      },
      (row) => {
        const text = JSON.stringify(row)
        writeSync(fd, (count ? ',' : '') + text + ']', count + 1)
        count += Buffer.byteLength(text) + (count ? 1 : 0)
        console.log(text)
      },
    )
    console.log(JSON.stringify(report))
    process.exitCode =
      report.verdict === 'passed' ? 0 : report.verdict === 'blocked' ? 1 : 2
  } finally {
    closeSync(fd)
  }
}

if (import.meta.main)
  void main().catch((error) => {
    const reasons = [
      'changed-media',
      'identical-builds',
      'changed-build',
      'arguments',
      'missing-server',
      'observation',
    ]
    const reason =
      error instanceof Error &&
      (reasons.includes(error.message) || isObservationReason(error.message))
        ? error.message
        : ((error as NodeJS.ErrnoException).code ?? 'collector')
    console.error(JSON.stringify({ verdict: 'pending', reason }))
    process.exitCode = 2
  })
