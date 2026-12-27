import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import { envWithoutHookGit } from './git-env.ts'
import { replayWorkEvents, type WorkExport } from './work-events.ts'

const script = join(import.meta.dirname, 'work-events.ts')
function repository(cwd = tempFolder('events')) {
  const options = {
    cwd,
    windowsHide: true,
    env: envWithoutHookGit(),
    encoding: 'utf8',
  } as const
  expect(spawnSync('git', ['init', '-q'], options).status).toBe(0)
  return (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], options)
}

const at = '2020-12-27T11:30:00.000Z'
it('exports an interrupted wait without inferring a start or end', () => {
  const run = repository()
  expect(run('record', '4367', 'wait', 'quota', at).status).toBe(0)
  expect(JSON.parse(run('export').stdout)).toEqual({
    version: 1,
    events: [{ ticket: 4367, transition: 'wait', reason: 'quota', at }],
  })
})

it('rejects private or malformed input without echoing or storing it', () => {
  const run = repository()
  for (const args of [
    ['record', '4367-private', 'ready'],
    ['record', '4367', 'private'],
    ['record', '4367', 'wait', 'private'],
    ['record', '4367', 'wait'],
    ['record', '4367', 'start', at, 'private'],
    ['record', '4367', 'start', '2026-02-30T11:30:00.000Z'],
    ['record', '4367', 'start', '2020-12-27T11:30:00.000+00:00'],
    ['export', 'private'],
  ]) {
    const result = run(...args)
    expect(result.status).toBe(1)
    expect(result.stdout + result.stderr).not.toContain('private')
  }
  expect(JSON.parse(run('export').stdout).events).toEqual([])
})

it('replays concurrent writes, retries and late boundaries once per ticket', async () => {
  const cwd = tempFolder('events')
  const run = repository(cwd)
  const record = (...args: string[]) =>
    promisify(execFile)(process.execPath, [script, 'record', ...args], {
      cwd,
      env: envWithoutHookGit(),
      windowsHide: true,
    })
  const later = '2020-12-27T11:31:00.000Z'
  await Promise.all([
    record('12', 'resume', later),
    record('12', 'resume', later),
    record('13', 'start', at),
    record('12', 'wait', 'quota', at),
  ])
  await record('12', 'wait', 'quota', '2020-12-27T11:30:30.000Z')
  await record('12', 'review', later)
  await record('12', 'finish')
  const { events } = JSON.parse(run('export').stdout) as WorkExport
  expect(events).toHaveLength(6)
  expect(events).toContainEqual({ ticket: 13, transition: 'start', at })
  expect(events.filter((event) => event.ticket === 12)).toEqual([
    { ticket: 12, transition: 'wait', reason: 'quota', at },
    {
      ticket: 12,
      transition: 'wait',
      reason: 'quota',
      at: '2020-12-27T11:30:30.000Z',
    },
    { ticket: 12, transition: 'resume', at: later },
    { ticket: 12, transition: 'review', at: later },
    { ticket: 12, transition: 'finish', at: expect.stringMatching(/Z$/) },
  ])
})

it('keeps a second wait when another clone resumed the ticket in between', () => {
  const first = repository()
  const second = repository()
  const resumed = '2020-12-27T11:31:00.000Z'
  const paused = '2020-12-27T11:32:00.000Z'
  expect(first('record', '12', 'wait', 'quota', at).status).toBe(0)
  expect(first('record', '12', 'wait', 'quota', paused).status).toBe(0)
  expect(second('record', '12', 'resume', resumed).status).toBe(0)
  const a = JSON.parse(first('export').stdout) as WorkExport
  const b = JSON.parse(second('export').stdout) as WorkExport
  expect(a.events.map((event) => event.at)).toEqual([at, paused])
  expect(replayWorkEvents([a, b, a]).map((event) => event.at)).toEqual([
    at,
    resumed,
    paused,
  ])
  expect(replayWorkEvents([a]).map((event) => event.at)).toEqual([at])
})

it('distinguishes a missing Git executable from journal storage failure', () => {
  const cwd = tempFolder('events')
  const result = spawnSync(process.execPath, [script, 'export'], {
    cwd,
    windowsHide: true,
    encoding: 'utf8',
    env: { ...envWithoutHookGit(), PATH: cwd },
  })
  expect(result.status).toBe(1)
  expect(result.stdout).toBe('')
  expect(result.stderr.trim()).toBe(
    'Work event repository lookup failed (ENOENT)',
  )
})
