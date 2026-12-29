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
