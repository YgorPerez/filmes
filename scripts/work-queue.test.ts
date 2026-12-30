import { renameSync } from 'node:fs'
import { execFile, execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import { envWithoutHookGit } from './git-env.ts'

const machine = {
  id: 'linux',
  account: 'a',
  model: 'm',
  limit: 1,
  lanes: [],
  available: true,
}
const input = {
  version: 1,
  issue: {
    number: 4373,
    state: 'open',
    assignees: [],
    issue_dependencies_summary: { blocked_by: 0 },
  },
  owner: 'YgorPerez',
  coordinator: 'one',
  account: 'a',
  model: 'm',
  base: 'spec/4365-delivery',
  branch: 'ticket/4373-work-queue',
  machines: [{ ...machine, id: 'win', lanes: [123] }, machine],
  histories: [
    {
      version: 1,
      events: [
        { ticket: 4373, transition: 'ready', at: '2026-12-27T10:00:00.000Z' },
      ],
    },
  ],
}
const script = join(import.meta.dirname, 'work-queue.ts')
function checkout(remote: string) {
  const cwd = tempFolder('coordinator')
  const options = { cwd, windowsHide: true, env: envWithoutHookGit() }
  execFileSync('git', ['init', '-q'], options)
  execFileSync('git', ['remote', 'add', 'work-queue', remote], options)
  return options
}

function clone(remote: string) {
  const options = checkout(remote)
  return async (command: string, changes = {}) => {
    const child = promisify(execFile)(
      process.execPath,
      [script, command],
      options,
    )
    child.child.stdin?.end(JSON.stringify({ ...input, ...changes }))
    return JSON.parse((await child).stdout)
  }
}

it('plans only ready work with matching capacity and native dependencies', async () => {
  const run = clone(tempFolder('offline'))
  expect(await run('plan')).toMatchObject({
    version: 1,
    status: 'planned',
    machine: 'linux',
    branch: input.branch,
    base: input.base,
  })
  expect(
    await run('plan', {
      machines: [
        input.machines[0],
        { ...machine, model: 'other' },
        { ...machine, id: 'mac', account: 'b' },
      ],
    }),
  ).toMatchObject({ status: 'machine-capacity' })
  expect(
    await run('plan', {
      issue: { ...input.issue, issue_dependencies_summary: { blocked_by: 1 } },
    }),
  ).toMatchObject({ status: 'dependency' })
  expect(
    await run('plan', {
      issue: { ...input.issue, assignees: [{ login: 'someone' }] },
    }),
  ).toMatchObject({ status: 'owned' })
  expect(await run('plan', { histories: [] })).toMatchObject({
    status: 'not-ready',
  })
})

function queue() {
  const remote = tempFolder('queue')
  execFileSync('git', ['init', '--bare', '-q', remote], {
    windowsHide: true,
    env: envWithoutHookGit(),
  })
  return { first: clone(remote), second: clone(remote), remote }
}

it('admits one coordinator across clones and reserves capacity until a lane is visible', async () => {
  const { first, second } = queue()
  const results = await Promise.all([
    first('claim'),
    second('claim', { coordinator: 'two' }),
  ])
  expect(
    results
      .map((r) => r.status)
      .sort((a: string, b: string) => a.localeCompare(b)),
  ).toEqual(['claimed', 'conflict'])
  expect(await first('claim')).toMatchObject({ status: 'conflict' })
  expect(
    await second('claim', {
      issue: { ...input.issue, number: 4374 },
      branch: 'ticket/4374-next',
      histories: [
        {
          version: 1,
          events: [{ ...input.histories[0].events[0], ticket: 4374 }],
        },
      ],
    }),
  ).toMatchObject({ status: 'machine-capacity' })
})

it('recovers the last checkpoint after quota and disconnection only once for the current owner', async () => {
  const { first, second, remote } = queue()
  const { revision } = await first('claim')
  const checkpoint = 'a'.repeat(40)
  const issue = { ...input.issue, assignees: [{ login: input.owner }] }
  const event = {
    ticket: 4373,
    transition: 'wait',
    reason: 'quota',
    at: '2026-12-27T11:00:00.000Z',
  }
  const waits = {
    version: 1,
    events: [event, { ...event, at: '2026-12-27T13:00:00.000Z' }],
  }
  const pause = {
    issue,
    revision,
    checkpoint,
    histories: [...input.histories, waits],
  }
  expect(await second('pause', { ...pause, coordinator: 'two' })).toMatchObject(
    { status: 'owned' },
  )
  const saved = await first('pause', pause)
  expect(saved).toMatchObject({ status: 'paused', checkpoint })
  const moved = join(tempFolder('disconnected'), 'remote')
  renameSync(remote, moved)
  try {
    expect(await second('inspect', { issue })).toMatchObject({
      status: 'unavailable',
    })
  } finally {
    renameSync(moved, remote)
  }
  expect(await second('inspect', { issue })).toMatchObject({
    status: 'paused',
    revision: saved.revision,
    checkpoint,
  })
  const resumed = {
    version: 1,
    events: [
      { ticket: 4373, transition: 'resume', at: '2026-12-27T12:00:00.000Z' },
    ],
  }
  const retry = {
    issue,
    revision: saved.revision,
    checkpoint,
    histories: [waits, resumed],
  }
  expect(await second('resume', retry)).toMatchObject({ status: 'quota' })
  resumed.events.push({
    ticket: 4373,
    transition: 'resume',
    at: '2026-12-27T14:00:00.000Z',
  })
  expect(
    await second('resume', { ...retry, checkpoint: 'b'.repeat(40) }),
  ).toMatchObject({ status: 'stale' })
  expect(await second('resume', { ...retry, revision })).toMatchObject({
    status: 'stale',
  })
  expect(
    await second('resume', { ...retry, coordinator: 'two' }),
  ).toMatchObject({ status: 'owned' })
  expect(
    await second('resume', { ...retry, base: 'spec/1-other' }),
  ).toMatchObject({ status: 'owned' })
  const results = await Promise.all([
    first('resume', retry),
    second('resume', retry),
  ])
  expect(results.filter((r) => r.status === 'resumed')).toMatchObject([
    { branch: input.branch, checkpoint },
  ])
  expect(await first('resume', retry)).toMatchObject({ status: 'stale' })
})

it('retires finished reservations without allowing stale ready snapshots to reopen them', async () => {
  const { first, second } = queue()
  const { revision } = await first('claim')
  const issue = { ...input.issue, assignees: [{ login: input.owner }] }
  const finish = {
    issue,
    revision,
    histories: [
      {
        version: 1,
        events: [
          {
            ticket: 4373,
            transition: 'finish',
            at: '2026-12-27T15:00:00.000Z',
          },
        ],
      },
    ],
  }
  expect(await first('finish', finish)).toMatchObject({ status: 'finished' })
  expect(await second('claim')).toMatchObject({ status: 'conflict' })
  expect(
    await second('claim', {
      issue: { ...input.issue, number: 4374 },
      branch: 'ticket/4374-next',
      histories: [
        {
          version: 1,
          events: [{ ...input.histories[0].events[0], ticket: 4374 }],
        },
      ],
    }),
  ).toMatchObject({ status: 'claimed' })
})

it('cancels a lost unassigned claim once without taking over another owner', async () => {
  const { first, second } = queue()
  await first('claim')
  expect(await second('claim')).toMatchObject({ status: 'conflict' })
  expect(await second('inspect', { owner: 'other' })).toMatchObject({
    status: 'owned',
  })
  const saved = await second('inspect')
  expect(saved).toMatchObject({ status: 'active', machine: 'linux' })
  const { revision } = saved
  expect(
    await second('cancel', { revision, coordinator: 'other' }),
  ).toMatchObject({ status: 'owned' })
  expect(
    await second('cancel', {
      revision,
      issue: { ...input.issue, assignees: [{ login: 'other' }] },
    }),
  ).toMatchObject({ status: 'owned' })
  expect(
    await second('cancel', {
      revision,
      issue: { ...input.issue, assignees: [{ login: input.owner }] },
    }),
  ).toMatchObject({ status: 'owned' })
  const attempts = await Promise.all([
    first('cancel', { revision }),
    second('cancel', { revision }),
  ])
  expect(attempts.filter((a) => a.status === 'cancelled')).toHaveLength(1)
  expect(await first('claim')).toMatchObject({ status: 'claimed' })
  expect(await second('cancel', { revision })).toMatchObject({
    status: 'stale',
  })
  expect(await second('claim')).toMatchObject({ status: 'conflict' })
})

it('keeps assigned or already occupied work out of unassigned recovery', async () => {
  const { first } = queue()
  const { revision } = await first('claim')
  expect(
    await first('cancel', {
      revision,
      machines: [{ ...machine, lanes: [4373] }],
    }),
  ).toMatchObject({ status: 'owned' })
  const { second } = queue()
  const assigned = await second('claim', {
    issue: { ...input.issue, assignees: [{ login: input.owner }] },
  })
  expect(assigned.status).toBe('claimed')
  expect(await second('cancel', { revision: assigned.revision })).toMatchObject(
    { status: 'owned' },
  )
})

it('rejects a second cancellation even when Git would report an identical push as up to date', async () => {
  const { first, remote } = queue()
  const { revision } = await first('claim')
  const options = checkout(remote)
  const rival = checkout(remote).cwd

  // Keep both real Git writers on the same second and identity. Let the
  // rival complete after the first commit is built but before its push.
  const preload = `
    import child from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    const spawn = child.spawnSync
    child.spawnSync = (file, args, options) => {
      if (file === 'git' && args[0] === 'commit-tree') {
        options.env.GIT_AUTHOR_DATE = options.env.GIT_COMMITTER_DATE = '2026-12-27T11:00:00Z'
      }
      if (file === 'git' && args[0] === 'push' && process.env.RIVAL) {
        const cwd = process.env.RIVAL
        delete process.env.RIVAL
        const result = child.execFileSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
          cwd, input: process.env.REQUEST, windowsHide: true
        })
        process.stdout.write(result)
      }
      return spawn(file, args, options)
    }
    syncBuiltinESMExports()
  `
  const request = JSON.stringify({ ...input, revision })
  const output = execFileSync(
    process.execPath,
    [
      '--import',
      'data:text/javascript,' + encodeURIComponent(preload),
      script,
      'cancel',
    ],
    {
      ...options,
      input: request,
      encoding: 'utf8',
      env: { ...options.env, RIVAL: rival, REQUEST: request },
    },
  )
  expect(
    output
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).status),
  ).toEqual(['cancelled', 'conflict'])
})

it('refuses simultaneous ready and blocked exports in either order, even after retries', async () => {
  const { first } = queue()
  const ready = input.histories[0]
  const event = ready.events[0]
  const wait = {
    version: 1,
    events: [{ ...event, transition: 'wait', reason: 'quota' }],
  }
  const earlier = {
    version: 1,
    events: [{ ...wait.events[0], at: '2026-12-27T09:00:00.000Z' }],
  }
  for (const pair of [
    [ready, wait],
    [wait, ready],
  ]) {
    for (const histories of [pair, [earlier, ...pair]]) {
      expect(await first('claim', { histories })).toMatchObject({
        status: 'not-ready',
      })
    }
  }
  expect(await first('claim', { histories: [ready, ready] })).toMatchObject({
    status: 'claimed',
  })
})

it('pauses and resumes an assigned lane failure once without a ticket commit', async () => {
  const { first, second } = queue()
  const { revision } = await first('claim')
  const issue = { ...input.issue, assignees: [{ login: input.owner }] }
  const event = (transition: string, minute: number) => ({
    ticket: 4373,
    transition,
    at: new Date(Date.UTC(2026, 11, 27, 10, minute)).toISOString(),
    ...(transition === 'wait' ? { reason: 'machine-capacity' } : {}),
  })
  const histories = (...extra: object[]) => [
    ...input.histories,
    {
      version: 1,
      events: [event('lane-requested', 1), ...extra, event('wait', 3)],
    },
  ]
  const pause = { issue, revision, histories: histories() }
  const occupied = {
    machines: [machine, { ...machine, id: 'other', lanes: [4373] }],
  }
  for (const change of [
    occupied,
    { machines: [] },
    { coordinator: 'other' },
    { revision: 'old' },
    { issue: input.issue },
    { issue: { ...issue, assignees: [{ login: 'other' }] } },
    { histories: histories(event('lane-acquired', 2)) },
    { histories: histories(event('start', 2)) },
  ])
    expect((await second('pause', { ...pause, ...change })).status).not.toBe(
      'paused',
    )
  const saved = await first('pause', pause)
  expect(saved.status).toBe('paused')
  expect(saved.checkpoint).toBeUndefined()
  const resume = {
    ...pause,
    revision: saved.revision,
    histories: histories(event('resume', 4)),
  }
  for (const change of [
    occupied,
    { revision },
    { coordinator: 'other' },
    { checkpoint: 'a'.repeat(40) },
    { histories: histories(event('lane-acquired', 2), event('resume', 4)) },
  ])
    expect((await second('resume', { ...resume, ...change })).status).not.toBe(
      'resumed',
    )
  const results = await Promise.all([
    first('resume', resume),
    second('resume', resume),
  ])
  expect(results.filter((r) => r.status === 'resumed')).toMatchObject([
    { branch: input.branch },
  ])
})

const nextTicket = {
  issue: { ...input.issue, number: 4374 },
  branch: 'ticket/4374-next',
  histories: [
    {
      version: 1,
      events: [{ ...input.histories[0].events[0], ticket: 4374 }],
    },
  ],
}

async function closedClaim(assignees: { login: string }[] = []) {
  const { first, second } = queue()
  const open = { ...input.issue, assignees }
  await first('claim', { issue: open })
  const issue = { ...open, state: 'closed' }
  const recovered = await second('inspect', { issue })
  expect(recovered).toMatchObject({
    status: 'active',
    revision: expect.any(String),
  })
  return { first, second, request: { issue, revision: recovered.revision } }
}

it('keeps a lost claim assigned to its coordinator after closure', async () => {
  const {
    second,
    request: { issue },
  } = await closedClaim([{ login: input.owner }])
  expect(await second('claim', nextTicket)).toMatchObject({
    status: 'machine-capacity',
  })
  for (const command of ['claim', 'resume'])
    expect(await second(command, { issue })).toMatchObject({
      status: 'not-ready',
    })
  expect(await second('inspect', { issue, coordinator: 'other' })).toEqual({
    version: 1,
    status: 'owned',
  })
})

it('recovers a lost claim after closure and frees capacity only on verified finish', async () => {
  const { first, second, request } = await closedClaim([{ login: input.owner }])
  const finish = {
    ...request,
    histories: [
      {
        version: 1,
        events: [
          {
            ticket: 4373,
            transition: 'finish',
            at: '2026-12-27T15:00:00.000Z',
          },
        ],
      },
    ],
  }
  expect(await second('finish', { ...finish, revision: 'old' })).toMatchObject({
    status: 'stale',
  })
  expect(await first('claim', nextTicket)).toMatchObject({
    status: 'machine-capacity',
  })
  expect(await second('finish', finish)).toMatchObject({ status: 'finished' })
  expect(await first('claim', nextTicket)).toMatchObject({ status: 'claimed' })
})

it('rejects normal commands for a lost claim after closure', async () => {
  const { first, second, request: cancel } = await closedClaim()
  for (const command of ['plan', 'claim', 'pause', 'resume'])
    expect(await second(command, cancel)).toMatchObject({ status: 'not-ready' })
  expect(await first('finish', cancel)).toMatchObject({ status: 'owned' })
})

it('protects a lost claim when ownership or assignment changes', async () => {
  const { second, request: cancel } = await closedClaim()
  for (const change of [
    { coordinator: 'other' },
    { issue: { ...cancel.issue, assignees: [{ login: input.owner }] } },
    { machines: [{ ...machine, lanes: [4373] }] },
  ])
    expect(await second('cancel', { ...cancel, ...change })).toMatchObject({
      status: 'owned',
    })
})

it('keeps a lost claim reserved when cancellation evidence is stale', async () => {
  const { first, request: cancel } = await closedClaim()
  const changed = {
    ...input.histories[0].events[0],
    at: '2026-12-27T11:00:00.000Z',
  }
  for (const change of [
    { revision: 'old' },
    { histories: [{ version: 1, events: [changed] }] },
    {
      histories: [
        ...input.histories,
        { version: 1, events: [{ ...changed, transition: 'start' }] },
      ],
    },
  ])
    expect(await first('cancel', { ...cancel, ...change })).toMatchObject({
      status: 'stale',
    })
  expect(await first('claim', nextTicket)).toMatchObject({
    status: 'machine-capacity',
  })
})

it('cancels a lost claim once when the issue closed before assignment', async () => {
  const { first, second, request: cancel } = await closedClaim()
  const attempts = await Promise.all([
    first('cancel', cancel),
    second('cancel', cancel),
  ])
  expect(attempts.filter((r) => r.status === 'cancelled')).toHaveLength(1)
  expect(await second('inspect', { issue: cancel.issue })).toMatchObject({
    status: 'missing',
  })
  expect(await second('claim', nextTicket)).toMatchObject({ status: 'claimed' })
})
