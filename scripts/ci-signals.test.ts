import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import { envWithoutHookGit } from './git-env.ts'

const head = 'a'.repeat(40)
const now = '2026-12-27T10:10:00Z'
const pull = {
  number: 17,
  headRefOid: head,
  state: 'OPEN',
  isDraft: false,
  mergeStateStatus: 'CLEAN',
  reviewDecision: 'APPROVED',
  reviewRequests: [],
}
const job = {
  id: 10,
  head_sha: head,
  name: 'check-app 1/2',
  status: 'completed',
  conclusion: 'success',
  completed_at: '2026-12-27T10:00:00Z',
}
const failed = {
  ...job,
  conclusion: 'failure',
  steps: [{ number: 5, conclusion: 'failure', name: 'private' }],
}

function coordinator() {
  const cwd = tempFolder('signals')
  const options = { cwd, windowsHide: true, env: envWithoutHookGit() }
  execFileSync('git', ['init', '-q'], options)
  let sequence = 0
  return async (checks: unknown[], fields: object = {}, at = now) => {
    const file = join(cwd, String(sequence++))
    writeFileSync(
      file,
      JSON.stringify({ pull: { ...pull, ...fields }, checks }),
    )
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [join(import.meta.dirname, 'ci-signals.ts'), '--fixture', file, at],
      options,
    )
    expect(stdout).not.toContain('private')
    return JSON.parse(stdout)
  }
}

it('reports one earliest failed step per group on the current head only', async () => {
  const check = coordinator()
  expect(
    await check([
      failed,
      {
        ...failed,
        id: 11,
        jobId: 101,
        name: 'check-app 2/2',
        steps: [{ number: 3, conclusion: 'failure' }],
      },
      { ...failed, id: 12, name: 'build', head_sha: 'b'.repeat(40) },
      { ...failed, id: 13, jobId: 103, name: 'kotlin' },
    ]),
  ).toMatchObject({
    version: 1,
    pull: 17,
    head,
    action: 'fix',
    failures: [
      { group: 'check-app', job: 101, step: 3 },
      { group: 'kotlin', job: 103, step: 5 },
    ],
    remind: false,
  })
})

it('uses the newest retry and waits for review or an actionable merge state', async () => {
  const check = coordinator()
  const green = [
    { ...job, id: 14 },
    failed,
    { ...job, id: 15, name: 'stories', conclusion: 'skipped' },
  ]
  expect(
    await check(green, {
      reviewDecision: 'REVIEW_REQUIRED',
      mergeStateStatus: 'BLOCKED',
    }),
  ).toMatchObject({ action: 'review', remind: false })
  expect(await check(green, { reviewRequests: [{}] })).toMatchObject({
    action: 'review',
    remind: false,
  })
  expect(await check(green, { isDraft: true })).toMatchObject({
    action: 'draft',
    remind: false,
  })
  expect(await check(green, { mergeStateStatus: 'DIRTY' })).toMatchObject({
    action: 'conflict',
    remind: false,
  })
  expect(await check([{ ...job, conclusion: 'cancelled' }])).toMatchObject({
    action: 'retry',
    remind: false,
  })
  expect(
    await check([{ ...job, status: 'queued', conclusion: null }]),
  ).toMatchObject({ action: 'wait', remind: false })
  expect(await check([{ ...job, conclusion: 'skipped' }])).toMatchObject({
    action: 'unknown',
    remind: false,
  })
  expect(await check(green)).toMatchObject({ action: 'ready', failures: [] })
})

it('reminds only one reader after ten green minutes, even across restarts', async () => {
  const check = coordinator()
  expect((await check([failed])).action).toBe('fix')
  const next = { headRefOid: 'b'.repeat(40) }
  const checks = [failed, { ...job, id: 20, head_sha: next.headRefOid }]
  expect((await check(checks, next, '2026-12-27T10:09:59Z')).remind).toBe(false)
  const readers = await Promise.all([check(checks, next), check(checks, next)])
  expect(readers.filter((r) => r.remind)).toHaveLength(1)
  expect((await check(checks, next)).remind).toBe(false)
})

it('counts inactivity from a delayed approval and never echoes invalid input', async () => {
  const check = coordinator()
  const approval = { updatedAt: '2026-12-27T10:12:00Z' }
  expect((await check([job], approval, '2026-12-27T10:21:59Z')).remind).toBe(
    false,
  )
  expect((await check([job], approval, '2026-12-27T10:22:00Z')).remind).toBe(
    true,
  )
  await expect(check([job], { headRefOid: 'private' })).rejects.toMatchObject({
    stderr: '{"version":1,"error":"invalid-input"}\n',
  })
})

it('retains only safe gh diagnostics for failed reads and malformed responses', () => {
  for (const [status, code, error] of [
    [4, undefined, 'github-read'],
    [null, 'ENOENT', 'github-read'],
    [null, 'ETIMEDOUT', 'github-timeout'],
    [0, undefined, 'github-invalid-json'],
  ] as const) {
    const preload = `
      import child from 'node:child_process'
      import { syncBuiltinESMExports } from 'node:module'
      const code = ${JSON.stringify(code)}
      child.spawnSync = () => ({
        status: ${status}, stderr: 'private', stdout: 'https://example.invalid',
        error: code && Object.assign(new Error('private'), { code }),
      })
      syncBuiltinESMExports()
    `
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'data:text/javascript,' + encodeURIComponent(preload),
        join(import.meta.dirname, 'ci-signals.ts'),
        '17',
      ],
      { encoding: 'utf8', windowsHide: true },
    )
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).toBe(
      JSON.stringify({
        version: 1,
        error,
        code: code ?? (status || undefined),
      }),
    )
  }
})
