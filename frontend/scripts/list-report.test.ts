import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

it('reports scroll and title separately from measured return positions', () => {
  const dir = tempFolder('list-report')
  const file = join(dir, 'returns.jsonl')
  const legacy = { y: 0, card: 'a' }
  const wanted = { ...legacy, top: 0 }
  const rows = [
    { wanted: legacy, kept: 0 },
    { wanted, kept: 1, top: -1 },
    { wanted, kept: 0, top: 2 },
    { wanted, kept: 0, top: null },
    { wanted, kept: 2, top: 0 },
    { wanted, top: 0 },
    { wanted, kept: 0, top: 0, traced: true },
  ]
  const launch = {
    project: 'desktop',
    by: 'key',
    name: 'return',
    build: 'test',
    traced: false,
    cards: ['a'],
  }
  writeFileSync(
    file,
    rows.map((row) => JSON.stringify({ ...launch, ...row })).join('\n'),
  )
  const script = fileURLToPath(new URL('./list-report.ts', import.meta.url))
  const report = execFileSync(process.execPath, [script, file], {
    encoding: 'utf8',
    windowsHide: true,
  })
  expect(report).toContain('| desktop | key | return | test | 6 | 4 | 5 | 1 |')
})

it('separates legacy, immediate, idle and timed out memory measurements', () => {
  const file = join(tempFolder('memory-report'), 'memory.jsonl')
  const base = {
    project: 'desktop',
    by: 'keyboard',
    build: 'test',
    name: 'memory',
    traced: false,
    when: 'trip 1',
  }
  const sample = { heap: 9_000_000, nodes: 878, listeners: 408 }
  const rows = [
    sample,
    { ...sample, phase: 'regular', pending: 5 },
    { ...sample, phase: 'immediate', pending: 3, nodes: 2000 },
    { ...sample, phase: 'idle', pending: 0, elapsed: 1800 },
    { phase: 'timeout', pending: 2, elapsed: 45_000, reason: 'images pending' },
  ]
  writeFileSync(
    file,
    rows.map((row) => JSON.stringify({ ...base, ...row })).join('\n'),
  )
  const script = fileURLToPath(new URL('./list-report.ts', import.meta.url))
  const report = execFileSync(process.execPath, [script, file], {
    encoding: 'utf8',
    windowsHide: true,
  })
  expect(report).toContain(
    '| trip 1 legacy | test | 1 | 9.0 | 878 | 408 | - | - |',
  )
  expect(report).toContain(
    '| trip 1 regular | test | 1 | 9.0 | 878 | 408 | 5 | - |',
  )
  expect(report).toContain(
    '| trip 1 immediate | test | 1 | 9.0 | 2000 | 408 | 3 | - |',
  )
  expect(report).toContain(
    '| trip 1 idle | test | 1 | 9.0 | 878 | 408 | 0 | 1800 |',
  )
  expect(report).toContain('| trip 1 images pending | test | 1 | 2 | 45000 |')
})
