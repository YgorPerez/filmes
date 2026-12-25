// The time to first byte of a page while the deploy runs, phase by phase,
// so a slow site during a deploy names the step that slowed it. `deploy.yml`
// calls it like this, from `frontend/`:
//
//   node scripts/ttfb.ts watch https://finder.temestudo.cloud/entrar ttfb.log &
//   node scripts/vps.ts --publish <sha> | node scripts/ttfb.ts stamp phases.log
//   node scripts/vps.ts --finish | node scripts/ttfb.ts stamp phases.log
//   node scripts/ttfb.ts report ttfb.log phases.log >> "$GITHUB_STEP_SUMMARY"
//
// `watch` asks for the page every second, from outside, as a visitor would,
// and writes `<epoch ms> <ttfb ms> <status>` per request (status 0 when it
// failed or took over 15 s). `stamp` passes `vps.ts`'s log through and
// writes each line with its epoch ms, after what the file has. `report` splits the samples by the
// `<step> took` lines: a step runs from the line before it (or the start of
// the log) to its own. It never fails the deploy: what it measures is only
// reported.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'

export type Sample = { at: number; ms: number; status: number }

export type Phase = { name: string; from: number; to: number }

/** How long a request may take before it counts as failed. */
const TIMEOUT_MS = 15_000

const STEP = /^\[vps\] (.+) took .+\.$/

export function parseSamples(text: string): Sample[] {
  return text
    .split('\n')
    .map((line) => line.trim().split(' ').map(Number))
    .filter((parts) => parts.length === 3 && parts.every(Number.isFinite))
    .map(([at, ms, status]) => ({ at, ms, status }) as Sample)
}

/** The steps of a stamped log. The first line, written before `vps.ts`
 * starts, is where the first step begins. */
export function parsePhases(text: string): Phase[] {
  const lines = text
    .split('\n')
    .map((line) => /^(\d+) (.*)$/.exec(line))
    .filter((match) => match !== null)
    .map((match) => ({ at: Number(match[1]), text: match[2] ?? '' }))
  const phases: Phase[] = []
  let from = lines[0]?.at
  for (const line of lines) {
    const step = STEP.exec(line.text)
    if (!step || from === undefined) continue
    phases.push({ name: step[1] ?? '', from, to: line.at })
    from = line.at
  }
  return phases
}

/** The value at a fraction of the sorted values, the nearest rank. */
function percentile(sorted: readonly number[], fraction: number) {
  const index = Math.ceil(fraction * sorted.length) - 1
  return sorted[Math.max(0, index)] ?? 0
}

type Row = {
  phase: string
  samples: number
  p50: number
  max: number
  failed: number
}

function row(phase: string, samples: readonly Sample[]): Row {
  const answered = samples.filter((s) => s.status >= 200 && s.status < 400)
  const sorted = answered.map((s) => s.ms).sort((a, b) => a - b)
  return {
    phase,
    samples: samples.length,
    p50: percentile(sorted, 0.5),
    max: sorted.at(-1) ?? 0,
    failed: samples.length - answered.length,
  }
}

/** One row before the first step, one per step, one after the last. */
export function summarize(
  samples: readonly Sample[],
  phases: readonly Phase[],
) {
  const first = phases[0]?.from ?? Infinity
  const last = phases.at(-1)?.to ?? -Infinity
  const rows = [
    row(
      'Before',
      samples.filter((s) => s.at < first),
    ),
  ]
  for (const { name, from, to } of phases)
    rows.push(
      row(
        name,
        samples.filter((s) => s.at >= from && s.at < to),
      ),
    )
  rows.push(
    row(
      'After',
      samples.filter((s) => s.at >= last),
    ),
  )
  return rows.filter((r) => r.samples > 0)
}

export function report(rows: readonly Row[], page: string) {
  if (!rows.length)
    return `### TTFB of ${page} during the deploy\n\nNo samples.\n`
  const lines = rows.map(
    (r) =>
      `| ${r.phase} | ${r.samples} | ${r.p50} ms | ${r.max} ms | ${r.failed} |`,
  )
  return [
    `### TTFB of ${page} during the deploy`,
    '',
    '| Phase | Requests | p50 | Max | Failed |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...lines,
    '',
  ].join('\n')
}

async function watch(url: string, file: string) {
  writeFileSync(file, '')
  for (;;) {
    const at = Date.now()
    const start = performance.now()
    let status = 0
    try {
      const response = await fetch(url, {
        redirect: 'manual',
        headers: { 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      status = response.status
      await response.body?.cancel()
    } catch {
      status = 0
    }
    const ms = Math.round(performance.now() - start)
    appendFileSync(file, `${at} ${ms} ${status}\n`)
    await sleep(Math.max(0, 1000 - ms))
  }
}

async function stamp(file: string) {
  appendFileSync(file, `${Date.now()} start\n`)
  for await (const line of createInterface({ input: process.stdin })) {
    appendFileSync(file, `${Date.now()} ${line}\n`)
    console.log(line)
  }
}

if (import.meta.main) {
  const [mode, a, b] = process.argv.slice(2)
  if (mode === 'watch' && a && b) await watch(a, b)
  else if (mode === 'stamp' && a) await stamp(a)
  else if (mode === 'report' && a && b) {
    const read = (path: string) => {
      try {
        return readFileSync(path, 'utf8')
      } catch {
        return ''
      }
    }
    const rows = summarize(parseSamples(read(a)), parsePhases(read(b)))
    console.log(report(rows, process.env.TTFB_PAGE ?? 'the page'))
  } else {
    console.error(
      'Usage: node scripts/ttfb.ts watch <url> <file> | stamp <file> | report <samples> <phases>',
    )
    process.exit(2)
  }
}
