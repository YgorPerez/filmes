// The VPS has one WireGuard peer, and every runner is it: the VPS answers only
// the last one that spoke, so a second job in the tunnel cuts the first one's
// connection. Each job that opens it waits its turn.

import { createRequire } from 'node:module'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from 'vite-plus/test'

const ROOT = resolve(import.meta.dirname, '../..')
const WORKFLOWS = join(ROOT, '.github/workflows')

// The engine's: nothing here has it.
const { parse } = createRequire(join(ROOT, 'packages/engine/package.json'))(
  'yaml',
) as { parse: (text: string, options: object) => unknown }

type Job = { steps?: { run?: string }[]; concurrency?: unknown }

const inTunnel = readdirSync(WORKFLOWS).flatMap((file) => {
  const { jobs } = parse(readFileSync(join(WORKFLOWS, file), 'utf8'), {
    merge: true,
  }) as { jobs: Record<string, Job> }
  return Object.entries(jobs)
    .filter(([, { steps = [] }]) =>
      steps.some(({ run }) => run?.includes('deploy-tunnel.sh')),
    )
    .map(([name, { concurrency }]) => ({ job: `${file} ${name}`, concurrency }))
})

test('every job that opens the tunnel to the VPS waits its turn', () => {
  expect(inTunnel.map(({ job }) => job)).toEqual(
    expect.arrayContaining(['app-update.yml publish', 'deploy.yml publish']),
  )
  const turn = {
    group: 'vps-tunnel',
    'cancel-in-progress': false,
    // Without it, a third job cancels the one that waits.
    queue: 'max',
  }
  expect(inTunnel).toEqual(
    inTunnel.map(({ job }) => ({ job, concurrency: turn })),
  )
})
