// The way of one Falha through the routine (#2933), a phase at a time, from the report to "corrigida". The agent has
// a part in one of them; the others are this script's, and each looks at the facts again before it acts.

import { join } from 'node:path'
import type { FailureLack } from '@filmes/engine'
import type { AgentRun, Outcome } from './agent.ts'
import {
  changeProblems,
  checksState,
  leaks,
  mergeProblems,
  privateWords,
  type Change,
} from './gate.ts'
import { OWNER, type GitHub } from './github.ts'
import type { Proof } from './proof.ts'
import type { Release } from '../finder-release.ts'
import { discard } from './sandbox.ts'
import type { Job, State } from './state.ts'
import type { Repository } from './workspace.ts'

const MINUTE = 60_000
const TRIES = 3
const ROUNDS = 3
const RETURNS = 2
/** How long one run waits for GitHub, and how long before the owner hears. */
const WAIT_MS = 75 * MINUTE
const LATE_MS = 6 * 60 * MINUTE
export const VERSION_FILE = 'packages/finder/app-version.json'

/** What the steps reach, which a test replaces. */
export type World = {
  state: State
  /** `failures.ts`, with the routine's own folder of cases. */
  failures: (...argv: string[]) => Promise<{ exit: number; out: string }>
  workspace: Repository
  github: Pick<
    GitHub,
    'open' | 'read' | 'checks' | 'failedLogs' | 'merge' | 'appUpdated'
  >
  agent: (run: Omit<AgentRun, 'login'>) => Promise<Outcome | null>
  prove: (
    workspace: Repository,
    folder: string,
    fix: { base: string; fix: string; changes: Change[] },
  ) => Promise<Proof>
  /** The version the live site says it is, or null. */
  live: () => Promise<string | null>
  /** Whether the live site passes the deploy's own check. */
  siteWorks: () => Promise<boolean>
  release: Release
  /** Names of this machine's user. */
  user: readonly string[]
  now: () => number
  wait: (ms: number) => Promise<void>
}

/** Goes on at once, waits for the next run, or is over. */
type Next = 'on' | 'later' | 'over'

type Kept = Parameters<typeof privateWords>[0]

/** What `failures.ts` printed. */
async function asked(world: World, ...argv: string[]) {
  const { exit, out } = await world.failures(...argv)
  if (exit !== 0) throw new Error(`failures ${argv[0]}: exit ${exit}`)
  return out
}

const tell = (
  world: World,
  failure: number,
  state: string,
  lacking: readonly FailureLack[],
) =>
  asked(
    world,
    ...['state', String(failure), state, '--tell'],
    ...(lacking.length > 0 ? ['--lacking', lacking.join(',')] : []),
  )

/** How the release's lock names it. */
const holderOf = ({ failure }: Job) => `failure ${failure}`

/** Leaves it with the owner: it waits by its PR, when there is one. */
async function toOwner(world: World, job: Job): Promise<Next> {
  if (!job.told) await tell(world, job.failure, 'investigating', ['owner'])
  job.told = true
  if (job.native) world.release.free(holderOf(job))
  if (job.pr === null) return 'over'
  job.phase = 'blocked'
  return 'later'
}

/** A case with nothing left to repeat it from. */
export async function notRepeated(
  world: World,
  failure: number,
  lacking: readonly FailureLack[],
): Promise<Next> {
  await tell(
    world,
    failure,
    'not_repeated',
    lacking.length > 0 ? lacking : ['steps'],
  )
  return 'over'
}

/** Text for a public page: no mention, link or mark-up of its own. */
const quoted = (text: string) =>
  `\`\`\`text\n${text.replaceAll('`', '’')}\n\`\`\``

const bodyOf = (summary: string, explanation: string, tests: string[]) =>
  [
    '## Problem\n',
    summary,
    '\n## Cause and fix\n',
    quoted(explanation),
    '\n## Verification\n',
    'The hourly routine ran these before the fix, where they fail, and after it, where they pass:\n',
    quoted(tests.join('\n')),
    '\n🤖 Generated with [Claude Code](https://claude.com/claude-code)',
  ].join('\n')

/** One answer of the agent, judged: the reason it goes back, or null. */
async function judged(
  world: World,
  job: Job,
  { explanation }: Outcome,
  { secrets, summary }: { secrets: string[]; summary: string },
): Promise<string | null> {
  const { workspace } = world
  const base = job.base!
  const layer = world.state.at('work')
  const fix = await workspace.commitOf(
    { checkout: workspace.checkout, layer },
    base,
    `${job.title}\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`,
  )
  const changes = await workspace.changes(base, fix)
  const problems = changeProblems(changes)
  const published = [
    explanation,
    ...changes.map(({ path, added }) => `${path}\n${added}`),
  ]
  if (published.some((text) => leaks(text, secrets)))
    problems.push(
      'the change or the explanation says something of the report that is private (a title, a name, a file, an address)',
    )
  if (problems.length > 0) return problems.join('\n')
  const proof = await world.prove(workspace, world.state.at('proof'), {
    base,
    fix,
    changes,
  })
  if (proof.problems.length > 0) return proof.problems.join('\n\n')
  job.fix = fix
  job.head = fix
  job.proof = { commit: fix, tests: proof.tests }
  job.native = proof.native
  job.body = bodyOf(summary, explanation, proof.tests)
  return null
}

async function investigate(world: World, job: Job): Promise<Next> {
  const { state, workspace } = world
  if (job.tries >= TRIES) return toOwner(world, job)
  job.tries += 1
  state.save(job)
  job.base = await workspace.update(job.base ?? undefined)
  await asked(world, 'state', String(job.failure), 'investigating')
  const report = String(job.report)
  const prepared = JSON.parse(await asked(world, 'prepare', report)) as {
    folder: string
    play: object
    playable: boolean
    untrusted: { unmatched: { what: string; here: string | null }[] }
  }
  const { data } = (
    JSON.parse(await asked(world, 'show', report)) as {
      untrusted: { data: Kept }
    }
  ).untrusted
  const known = {
    secrets: [...privateWords(data), ...world.user],
    summary: await asked(world, 'summary', report),
  }
  const { play, playable, untrusted } = prepared
  const evidence = [
    await asked(world, 'show', report, '--fenced'),
    '',
    `The case here: ${JSON.stringify({ play, playable })}`,
    // Words of `failure-case.ts`, without the report's own beside them.
    `Not as reported: ${untrusted.unmatched.map(({ what }) => what).join(', ') || 'nothing'}`,
  ].join('\n')

  const layer = state.at('work')
  discard(layer)
  const sandbox = { checkout: workspace.checkout, layer }
  if (job.fix !== null) {
    const paths = (await workspace.changes(job.base, job.fix))
      .filter(({ status }) => status !== 'D')
      .map(({ path }) => path)
    await workspace.place(job.fix, paths, sandbox)
  }
  for (let round = 0; round < ROUNDS; round++) {
    if (state.paused) return 'later'
    const outcome = await world.agent({
      sandbox,
      folder: prepared.folder,
      report: job.report,
      evidence,
      feedback: job.feedback,
    })
    if (outcome === null) throw new Error('the agent gave no answer')
    if (outcome.outcome === 'needs_owner') return toOwner(world, job)
    if (outcome.outcome === 'not_repeated')
      return job.pr === null
        ? notRepeated(world, job.failure, outcome.lacking)
        : toOwner(world, job)
    job.feedback = await judged(world, job, outcome, known)
    if (job.feedback === null) {
      job.phase = 'proved'
      return 'on'
    }
    state.save(job)
  }
  return toOwner(world, job)
}

/** Pushes the proven commit, with the next version of the app over it when
 * it needs an APK. */
async function propose(world: World, job: Job): Promise<Next> {
  if (world.state.paused) return 'later'
  if (!job.native) world.release.free(holderOf(job))
  else if (job.head === job.fix) {
    const version = await world.release.take(holderOf(job))
    if (version === null) return 'later'
    job.head = await world.workspace.commitFile(
      job.fix!,
      VERSION_FILE,
      `{ "code": ${version.code}, "name": "${version.name}" }\n`,
      `Bump the app to ${version.name}\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`,
    )
    world.state.save(job)
  }
  await world.workspace.push(job.head!, job.branch)
  job.pr ??= await world.github.open(job.branch, job.title, job.body)
  job.phase = 'proposed'
  job.since = world.now()
  return 'on'
}

/** Why the commit is not the proven one, from git itself. */
async function commitProblems({ workspace }: World, job: Job) {
  const { base, fix, head } = job
  const problems = changeProblems(await workspace.changes(base!, fix!))
  if (job.proof?.commit !== fix) problems.push('the proof is of another commit')
  if (head !== fix) {
    const over = await workspace.changes(fix!, head!)
    if (!job.native || over.some(({ path }) => path !== VERSION_FILE))
      problems.push('there is more over the fix than the version')
  }
  return problems
}

async function merge(world: World, job: Job): Promise<Next> {
  const { github, state } = world
  const deadline = world.now() + WAIT_MS
  const paths = (await world.workspace.changes(job.base!, job.head!)).map(
    ({ path }) => path,
  )
  for (;;) {
    const pr = await github.read(job.pr!)
    if (pr.state === 'MERGED' && pr.merge !== null && pr.head === job.head) {
      job.merge = pr.merge
      job.phase = 'merged'
      job.since = world.now()
      return 'on'
    }
    if (pr.state === 'CLOSED') {
      if (job.native) world.release.free(holderOf(job))
      return 'over'
    }
    const checks = checksState(await github.checks(job.head!), paths)
    if (checks.state === 'red') {
      if (job.returns >= RETURNS || pr.head !== job.head)
        return toOwner(world, job)
      job.returns += 1
      job.feedback = `CI failed: ${checks.names.join(', ')}\n${await github.failedLogs(job.head!)}`
      job.phase = 'investigating'
      return 'on'
    }
    if (checks.state === 'green' && pr.mergeable !== 'UNKNOWN') {
      if (state.paused) return 'later'
      const problems = [
        ...mergeProblems(
          pr,
          {
            pr: job.pr!,
            branch: job.branch,
            head: job.head!,
            proof: job.proof,
          },
          OWNER,
        ),
        ...(await commitProblems(world, job)),
      ]
      if (problems.length > 0) return toOwner(world, job)
      await github.merge(job.pr!, job.head!)
      // Read again: what GitHub says of the PR is what counts.
      continue
    }
    if (world.now() - job.since > LATE_MS) return toOwner(world, job)
    if (world.now() > deadline) return 'later'
    await world.wait(MINUTE)
  }
}

/** Waits until the live site is of a commit that has the fix. */
async function confirm(world: World, job: Job): Promise<Next> {
  const { workspace, github } = world
  const deadline = world.now() + WAIT_MS
  const has = (commit: string) => workspace.isAncestor(job.merge!, commit)
  const paths = (await workspace.changes(job.base!, job.fix!)).map(
    ({ path }) => path,
  )
  const byUpdate =
    !job.native && paths.some((path) => path.startsWith('packages/finder/'))
  for (;;) {
    await workspace.fetch()
    const version = await world.live()
    const commit = /-([\da-f]{9,40})$/.exec(version ?? '')?.[1]
    if (
      version !== null &&
      commit !== undefined &&
      (await has(commit)) &&
      (await world.siteWorks()) &&
      (job.client === 'site' || !byUpdate || (await github.appUpdated(has)))
    ) {
      job.version = version
      job.phase = job.native ? 'release' : 'fixed'
      return 'on'
    }
    if (world.now() - job.since > LATE_MS && !job.told) {
      await tell(world, job.failure, 'investigating', ['owner'])
      job.told = true
    }
    if (world.now() > deadline) return 'later'
    await world.wait(MINUTE)
  }
}

async function publishApk(world: World, job: Job): Promise<Next> {
  if (world.state.paused) return 'later'
  try {
    await world.release.publish(job.merge!, holderOf(job))
  } catch (error) {
    // The next run tries again from the start; she hears of it once.
    if (!job.told) await tell(world, job.failure, 'investigating', ['owner'])
    job.told = true
    world.state.save(job)
    throw error
  }
  job.phase = 'fixed'
  return 'on'
}

async function settle(world: World, job: Job): Promise<Next> {
  await asked(
    world,
    ...['state', String(job.failure), 'fixed'],
    ...['--version', job.version!, '--tell'],
  )
  return 'over'
}

/** A PR left with the owner: hers to merge, or to close. */
async function blocked(world: World, job: Job): Promise<Next> {
  const pr = await world.github.read(job.pr!)
  if (pr.state === 'CLOSED') return 'over'
  if (pr.state === 'OPEN' || pr.merge === null) return 'later'
  // An APK that waited for her is hers to publish.
  job.native = false
  job.merge = pr.merge
  job.phase = 'merged'
  job.since = world.now()
  return 'on'
}

const STEPS = {
  investigating: investigate,
  proved: propose,
  proposed: merge,
  merged: confirm,
  release: publishApk,
  fixed: settle,
  blocked,
} as const

/** Takes a Falha as far as it goes now. Where it stopped. */
export async function advance(world: World, job: Job): Promise<string> {
  for (;;) {
    const next = await STEPS[job.phase](world, job)
    if (next === 'over') {
      world.state.drop(job.failure)
      return 'over'
    }
    world.state.save(job)
    if (next === 'later') return job.phase
  }
}

/** The branch and the title of a new Falha's fix. */
export const newJob = (
  failure: number,
  report: number,
  client: Job['client'],
  code: string,
  now: number,
): Job => ({
  failure,
  report,
  client,
  phase: 'investigating',
  branch: join('routine', `failure-${failure}-${now.toString(36)}`),
  tries: 0,
  returns: 0,
  feedback: null,
  base: null,
  fix: null,
  proof: null,
  native: false,
  title: `Reported failure ${failure}: fix ${code}`,
  body: '',
  head: null,
  pr: null,
  since: now,
  merge: null,
  version: null,
  told: false,
})
