import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { buildDigest, collect } from './collect.ts'
import type { Measurement, Trial } from '../lab-regression/index.ts'
import { regression } from './index.ts'

const sample = {
  startupMs: 120,
  windows: [{ observedMs: 600000, gapMs: 0, waitingMs: 0 }],
  cpuPercent: 10,
  peakMemoryMiB: 250,
  bandwidthKbps: 500,
  confirmedDefect: false,
}

it('identifies the client assets as well as the local server', () => {
  const root = tempFolder('pair-build')
  for (const folder of ['server', 'public']) mkdirSync(join(root, folder))
  writeFileSync(join(root, 'server/index.mjs'), 'a')
  const first = buildDigest(root)
  writeFileSync(join(root, 'public/client.js'), 'b')
  const second = buildDigest(root)
  expect(second).not.toBe(first)
  writeFileSync(join(root, 'server/index.mjs'), 'c')
  expect(buildDigest(root)).not.toBe(second)
})

it('never promotes smoke windows or allows identical full builds', async () => {
  const rows: (Measurement & Trial)[] = []
  const short = async () => ({
    ...sample,
    windows: [{ observedMs: 12000, gapMs: 0, waitingMs: 0 }],
  })
  expect(
    await collect('smoke', 'a', 'a', short, (row) => rows.push(row)),
  ).toMatchObject({ verdict: 'pending' })
  expect(rows.map((r) => r.build)).toEqual(['base', 'candidate'])
  expect(await regression(rows)).toBe('incomplete')
  await expect(
    collect('full', 'a', 'a', short, (row) => rows.push(row)),
  ).rejects.toThrow('identical-builds')
})

it('alternates same-session builds and repeats without intrusive recording', async () => {
  const rows: (Measurement & Trial & { buildId: string })[] = []
  const report = await collect(
    'full',
    'a',
    'b',
    async (trial) => ({
      ...sample,
      cpuPercent: trial.phase === 'capture' ? 30 : 10,
    }),
    (row) => rows.push(row),
  )
  expect(report).toMatchObject({ intrusive: true, verdict: 'passed' })
  expect(new Set(rows.map((row) => row.host)).size).toBe(1)
  for (const phase of ['plain', 'capture', 'rerun'])
    expect(
      rows.filter((row) => row.phase === phase).map((row) => row.buildId),
    ).toEqual(['a', 'b', 'b', 'a', 'a', 'b'])
  expect(await regression(rows)).toBe('passed')
})
