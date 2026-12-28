import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import { envWithoutHookGit } from './git-env.ts'
import { workEvents } from './work-events.ts'
import { lanes, roomProblems, type Machine } from './lane.ts'

const ROOMY: Machine = { memory: 20, disk: 200, cpu: 0.1 }
const git = (cwd: string, ...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
    { cwd, encoding: 'utf8', env: envWithoutHookGit() },
  )
  if (status !== 0) throw new Error(stderr)
  return stdout.trim()
}

/** A clone of a bare `origin`, with a `master` of one commit. */
function clone(machine = ROOMY, cap?: number) {
  const folder = tempFolder('lanes')
  const main = join(folder, 'filmes')
  mkdirSync(main)
  git(folder, 'init', '-q', '--bare', '-b', 'master', 'origin.git')
  git(main, 'init', '-q', '-b', 'master')
  writeFileSync(join(main, 'pnpm-lock.yaml'), 'one\n')
  git(main, 'add', '.')
  git(main, 'commit', '-q', '-m', 'one')
  git(main, 'remote', 'add', 'origin', join(folder, 'origin.git'))
  git(main, 'push', '-q', '-u', 'origin', 'master')
  if (cap !== undefined) git(main, 'config', 'filmes.lanes', String(cap))
  const installs: string[] = []
  const all = lanes(main, {
    machine: () => machine,
    install: (lane) => installs.push(basename(lane)),
  })
  return { ...all, installs, main }
}

it('a released lane is taken again without another install, and a cap holds', async () => {
  const { take, release, list, installs } = clone(ROOMY, 1)
  const first = await take('ticket/1-a')
  expect(git(first, 'branch', '--show-current')).toBe('ticket/1-a')
  expect(await take('ticket/1-a')).toBe(first)
  await expect(take('ticket/2-b')).rejects.toThrow(/at 1\..*ticket\/1-a/s)
  await release('1')
  expect(list()).toMatchObject([{ number: 1, branch: null, work: [] }])
  expect(await take('ticket/2-b')).toBe(first)
  expect(installs).toEqual(['lane-1'])
})

it('a lane with a changed file or an unpushed commit is not released', async () => {
  const { take, release } = clone()
  const lane = await take('ticket/1-a')
  writeFileSync(join(lane, 'new.ts'), 'mine\n')
  await expect(release('1')).rejects.toThrow('1 changed files')
  git(lane, 'add', '.')
  git(lane, 'commit', '-q', '-m', 'mine')
  await expect(release(lane)).rejects.toThrow('1 commits on no remote')
  git(lane, 'push', '-q', 'origin', 'ticket/1-a')
  expect((await release(lane)).branch).toBe('ticket/1-a')
})

it('work left on no branch is nobody else’s to take', async () => {
  const { take } = clone()
  const lane = await take('ticket/1-a')
  git(lane, 'switch', '-q', '--detach')
  writeFileSync(join(lane, 'new.ts'), 'mine\n')
  expect(basename(await take('ticket/2-b'))).toBe('lane-2')
})

it('without a cap, only the room of the machine limits the lanes', async () => {
  const { take, list } = clone()
  for (const id of [1, 2, 3, 4]) await take(`ticket/${id}-a`)
  expect(list()).toHaveLength(4)
})

it('a busy machine hands out no free lane, and gives back the one of the branch', async () => {
  const machine = { ...ROOMY }
  const { take, release } = clone(machine)
  const mine = await take('ticket/1-a')
  await take('ticket/2-b')
  await release('2')
  machine.cpu = 0.95
  await expect(take('ticket/3-c')).rejects.toThrow('95% of the CPU')
  expect(await take('ticket/1-a')).toBe(mine)
  machine.cpu = 0.1
  machine.disk = 1
  expect(basename(await take('ticket/3-c'))).toBe('lane-2')
  await expect(take('ticket/4-d')).rejects.toThrow('1.0 GB of disk free')
})

it('a machine may say how busy its CPU can be', async () => {
  const machine = { ...ROOMY, cpu: 0.85 }
  const { take, main } = clone(machine)
  await expect(take('ticket/1-a')).rejects.toThrow('the limit is 80%')
  git(main, 'config', 'filmes.cpu', '90')
  const open = lanes(main, { machine: () => machine, install: () => {} })
  expect(basename(await open.take('ticket/1-a'))).toBe('lane-1')
  machine.cpu = 0.91
  await expect(open.take('ticket/2-b')).rejects.toThrow('the limit is 90%')
  git(main, 'config', 'filmes.cpu', 'much')
  expect(() => lanes(main, { install: () => {} })).toThrow(
    'filmes.cpu is "much"',
  )
})

it('a new lane needs room, and the refusal says what is short', async () => {
  const { take } = clone({ memory: 1.5, disk: 200, cpu: 0.95 })
  await expect(take('ticket/1-a')).rejects.toThrow(
    /1\.5 GB of memory free.*95% of the CPU/,
  )
  expect(roomProblems(ROOMY)).toEqual([])
})

it('shares requests, capacity waits and acquisitions across lanes without branch details', async () => {
  const { take, main } = clone(ROOMY, 1)
  const lane = await take('ticket/12-private')
  await expect(take('ticket/13-private')).rejects.toThrow(/at 1\./)
  const history = workEvents(lane).export()
  expect(history).toEqual(workEvents(main).export())
  expect(history.events).toEqual([
    { ticket: 12, transition: 'lane-requested', at: expect.any(String) },
    { ticket: 12, transition: 'lane-acquired', at: expect.any(String) },
    { ticket: 13, transition: 'lane-requested', at: expect.any(String) },
    {
      ticket: 13,
      transition: 'wait',
      reason: 'machine-capacity',
      at: expect.any(String),
    },
  ])
})

it('keeps lane access when the local journal is unavailable and reports only the failure type', async () => {
  const { main } = clone()
  mkdirSync(join(main, '.git', 'work-events-v1.sqlite'))
  const messages: string[] = []
  const { take } = lanes(main, {
    machine: () => ROOMY,
    install: () => {},
    log: (message) => {
      if (message.startsWith('Work event')) messages.push(message)
    },
  })
  expect(basename(await take('ticket/12-private'))).toBe('lane-1')
  // SQLITE_CANTOPEN, or its extended code for a directory: it depends on the
  // SQLite and the system.
  const failure = expect.stringMatching(
    /^Work event storage failed \((14|526)\)$/,
  )
  expect(messages).toEqual([failure, failure])
})
