import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'

test('menu motion is timed separately from successful and failed checks', () => {
  const file = join(tempFolder('flow-report'), 'mixed.jsonl')
  const launch = {
    project: 'desktop',
    by: 'keyboard',
    build: 'base',
    traced: false,
  }
  const rows = [
    { name: 'restored', ok: true },
    { name: 'return', taken: 50, landed: 60, first: false },
    { name: 'return', drafted: 2, kept: 2 },
    {
      name: 'menu motion',
      command: 'menu, close',
      release: 55,
      transition: 6,
      first: 12,
      complete: 132,
      gaps: [8, 12],
    },
    { name: 'restored', ok: false },
    {
      name: 'menu motion',
      command: 'menu, first',
      release: 50,
      transition: null,
      first: 110,
      complete: 110,
      gaps: [],
    },
    { name: 'menu motion', command: 'menu, close', traced: true, gaps: [90] },
  ]
  writeFileSync(
    file,
    rows.map((row) => JSON.stringify({ ...launch, ...row })).join('\n'),
  )
  const report = execFileSync(
    process.execPath,
    [join(import.meta.dirname, 'flow-report.ts'), file],
    {
      encoding: 'utf8',
      windowsHide: true,
    },
  )
  expect(report).not.toContain('| menu motion |')
  expect(report).toContain('| restored | base | 2 | — | — | 1 |')
  expect(report).toContain('| return | base | 1 | — | — | 1 |')
  expect(report).toContain('Profile menu motion, in ms')
  expect(report).toContain(
    '| menu, close | base | 1 | 55 | 6.00 | 12.00 | 132 | 2 | 10.00 | 12.00 |',
  )
  expect(report).toContain(
    '| menu, first | base | 1 | 50 | — | 110 | 110 | 0 | — | — |',
  )
})
