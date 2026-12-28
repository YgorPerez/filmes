// The way of one Falha through the routine (#2933), a phase at a time, from the report to "corrigida". The agent has
// a part in one of them; the others are this script's, and each looks at the facts again before it acts.

import type { FailureLack, FailureReport } from '@filmes/engine'
import { publicSummary } from '../failure-case.ts'
import type { AgentRun, NoAnswer, Outcome } from './agent.ts'
import {
  changeProblems,
  checksState,
  hasUnseen,
  leaks,
  mergeProblems,
  privateWords,
  screensOf,
  type Change,
  type Secrets,
} from './gate.ts'
import { evidenceOf } from './evidence.ts'
import { OWNER, type GitHub, type Published } from './github.ts'
import type { Proof } from './proof.ts'
import { ROUTINE, type Release } from '../finder-release.ts'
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
const VERSION_FILE = 'packages/finder/app-version.json'

/** What the steps reach, which a test replaces. */
export type World = {
  state: State
  /** `failures.ts`, with the routine's own folder of cases. */
  failures: (...argv: string[]) => Promise<{ exit: number; out: string }>
  workspace: Repository
  github: Omit<GitHub, 'token'>
  agent: (run: Omit<AgentRun, 'login'>) => Promise<Outcome | NoAnswer>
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

type Kept = Parameters<typeof privateWords>[0] & { report: FailureReport }

export const today = (world: World) =>
  new Date(world.now()).toISOString().slice(0, 10)

/** Whether the agent may start for one, by the day's count (`state.ts`). */
export const mayStart = (world: World, { vouched }: Pick<Job, 'vouched'>) =>
  world.state.mayStart(today(world), vouched)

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
    'state',
    String(failure),
    state,
    '--tell',
    ...(lacking.length > 0 ? ['--lacking', lacking.join(',')] : []),
  )

/** How the release's lock names it. */
const holderOf = ({ failure }: Job) => `${ROUTINE}${failure}`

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

type Page = {
  summary: string
  explanation: string
  tests: readonly string[]
}

const bodyOf = (
  { summary, explanation, tests }: Page,
  screens: readonly string[],
) =>
  [
    '## Problem\n',
    summary,
    '\n## Cause and fix\n',
    quoted(explanation),
    '\n## Verification\n',
    'The hourly routine ran these before the fix, where they fail, and after it, where they pass:\n',
    quoted(tests.join('\n')),
    ...(screens.length > 0
      ? [
          '\n## Waits for the owner\n',
          'It changes what a person sees, and there are no captures here:\n',
          quoted(screens.join('\n')),
        ]
      : []),
    '\n🤖 Generated with [Claude Code](https://claude.com/claude-code)',
  ].join('\n')

const PRIVATE =
  'the change, the names of its tests or the explanation says something of the report that is private (a title, a name, a file, an address)'
const UNSEEN =
  'the explanation or the name of a test has bytes or marks that no reader sees'

/** What of `secrets` the page's own words do not say already: a film may be
 * called "Android". */
const beyond = (own: string, { phrases, words }: Secrets): Secrets => ({
  phrases: phrases.filter((one) => !leaks(own, { phrases: [one], words: [] })),
  words: words.filter((one) => !leaks(own, { phrases: [], words: [one] })),
})

/** Why the PR, as it will be, may not be read by everyone. */
function pageProblems(
  { title, body, screens }: Job,
  { explanation, tests, summary }: Page,
  secrets: Secrets,
) {
  // What the agent wrote may say no secret at all; the whole, none of its own.
  const written = [explanation, ...tests].join('\n')
  const page = `${title}\n${body}`
  const own = `${title}\n${bodyOf({ summary, explanation: '', tests: [] }, screens)}`
  return [
    ...(leaks(written, secrets) || leaks(page, beyond(own, secrets))
      ? [PRIVATE]
      : []),
    ...(hasUnseen(page) ? [UNSEEN] : []),
  ]
}

/** One answer of the agent, judged: the reason it goes back, or null. */
async function judged(
  world: World,
  job: Job,
  { explanation }: Outcome,
  { secrets, summary }: { secrets: Secrets; summary: string },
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
  if (published.some((text) => leaks(text, secrets))) problems.push(PRIVATE)
  if (problems.length > 0) return problems.join('\n')
  const proof = await world.prove(workspace, world.state.at('proof'), {
    base,
    fix,
    changes,
  })
  if (proof.problems.length > 0) return proof.problems.join('\n\n')
  const page = { summary, explanation, tests: proof.tests }
  job.screens = screensOf(changes)
  job.body = bodyOf(page, job.screens)
  const said = pageProblems(job, page, secrets)
  if (said.length > 0) return said.join('\n')
  job.fix = fix
  job.head = fix
  job.proof = { commit: fix, tests: proof.tests }
  job.native = proof.native
  return null
}

/** What the agent is given of the report, and what must not leave with it. */
async function caseOf(world: World, { report: id, failure, base }: Job) {
  const { workspace } = world
  const { folder, play, playable, untrusted } = JSON.parse(
    await asked(world, 'prepare', String(id)),
  ) as {
    folder: string
    play: object
    playable: boolean
    untrusted: { unmatched: { what: string }[] }
  }
  const { data } = (
    JSON.parse(await asked(world, 'show', String(id))) as {
      untrusted: { data: Kept }
    }
  ).untrusted
  const { report, named } = await evidenceOf(data.report, workspace.git, base!)
  const { phrases, words } = privateWords(data)
  const common = new Set(await workspace.alreadySays(words, base!))
  return {
    folder,
    known: {
      secrets: {
        phrases: [...phrases, ...world.user],
        words: words.filter((word) => !common.has(word)),
      },
      summary: publicSummary({ id, failure, report }),
    },
    // Nothing here is in a stranger's words: `evidence.ts`.
    evidence: [
      '```json',
      JSON.stringify({ ...report, named }, null, 2),
      '```',
      '',
      `The case here: ${JSON.stringify({ play, playable })}`,
      // Words of `failure-case.ts`, without the report's own beside them.
      `Not as reported: ${untrusted.unmatched.map(({ what }) => what).join(', ') || 'nothing'}`,
    ].join('\n'),
  }
}

/** A new layer over the clone, with the last try's changes. */
async function layerFor({ state, workspace }: World, job: Job) {
  const layer = state.at('work')
  discard(layer)
  const sandbox = { checkout: workspace.checkout, layer }
  if (job.fix !== null) {
    const paths = (await workspace.changes(job.base!, job.fix))
      .filter(({ status }) => status !== 'D')
      .map(({ path }) => path)
    await workspace.place(job.fix, paths, sandbox)
  }
  return sandbox
}

/** The account is over its usage limit: no Falha can use the agent now. */
export class UsageLimit extends Error {}

/** The agent once; null when its answer goes back to it. */
async function round(
  world: World,
  job: Job,
  { known, ...given }: Awaited<ReturnType<typeof caseOf>>,
  sandbox: AgentRun['sandbox'],
): Promise<Next | null> {
  world.state.countStart(today(world), job.vouched)
  const outcome = await world.agent({
    ...given,
    sandbox,
    report: job.report,
    feedback: job.feedback,
  })
  if ('noAnswer' in outcome) {
    const why = `the agent gave no answer: ${outcome.noAnswer}`
    if (!outcome.limited) throw new Error(why)
    // The Falha had no part in it: the next run tries as if for the first time.
    world.state.giveBack(today(world), job.vouched)
    job.tries -= 1
    world.state.save(job)
    throw new UsageLimit(why)
  }
  if (outcome.outcome === 'not_repeated' && job.pr === null)
    return notRepeated(world, job.failure, outcome.lacking)
  if (outcome.outcome !== 'fixed') return toOwner(world, job)
  job.feedback = await judged(world, job, outcome, known)
  if (job.feedback === null) {
    job.phase = 'proved'
    return 'on'
  }
  world.state.save(job)
  return null
}

async function investigate(world: World, job: Job): Promise<Next> {
  const { state, workspace } = world
  if (job.tries >= TRIES) return toOwner(world, job)
  if (!mayStart(world, job)) return 'later'
  job.tries += 1
  state.save(job)
  job.base = await workspace.update(job.base ?? undefined)
  await asked(world, 'state', String(job.failure), 'investigating')
  const [given, sandbox] = await Promise.all([
    caseOf(world, job),
    layerFor(world, job),
  ])
  for (let rounds = 0; rounds < ROUNDS; rounds++) {
    if (state.paused || !mayStart(world, job)) return 'later'
    const next = await round(world, job, given, sandbox)
    if (next !== null) return next
  }
  return toOwner(world, job)
}

/** Pushes the proven commit, with the next version of the app over it when
 * it needs an APK. */
async function propose(world: World, job: Job): Promise<Next> {
  if (world.state.paused) return 'later'
  if (!job.native || job.screens.length > 0) world.release.free(holderOf(job))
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
  // The owner looks at a screen before it goes out.
  if (job.screens.length > 0) return toOwner(world, job)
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

/** Looks every minute, for as long as one run waits. */
async function until(
  world: World,
  look: () => Promise<Next | null>,
): Promise<Next> {
  const deadline = world.now() + WAIT_MS
  for (;;) {
    const next = await look()
    if (next !== null) return next
    if (world.now() > deadline) return 'later'
    await world.wait(MINUTE)
  }
}

const isLate = (world: World, job: Job) => world.now() - job.since > LATE_MS

/** A PR that is no longer open: what GitHub says of it is what counts. */
function ended(world: World, job: Job, pr: Published): Next | null {
  if (pr.state === 'MERGED' && pr.merge !== null && pr.head === job.head) {
    job.merge = pr.merge
    job.phase = 'merged'
    job.since = world.now()
    return 'on'
  }
  if (pr.state !== 'CLOSED') return null
  if (job.native) world.release.free(holderOf(job))
  return 'over'
}

/** Red checks: the agent reads what they said, up to twice. */
async function sentBack(world: World, job: Job, names: string[]) {
  job.returns += 1
  job.feedback = `CI failed: ${names.join(', ')}\n${await world.github.failedLogs(job.head!)}`
  job.phase = 'investigating'
  return 'on' as const
}

async function mergeGreen(
  world: World,
  job: Job,
  pr: Published,
): Promise<Next | null> {
  const { state, github } = world
  if (state.paused || (await github.masterRed())) return 'later'
  // One at a time: the suite of the last merge says whether `master` works.
  const merging = ({ failure, phase }: Job) =>
    phase === 'merged' && failure !== job.failure
  if (state.jobs().some(merging)) return 'later'
  const { pr: number, branch, head, proof } = job
  const problems = [
    ...mergeProblems(pr, { pr: number!, branch, head: head!, proof }, OWNER),
    ...(await commitProblems(world, job)),
  ]
  if (problems.length > 0) return toOwner(world, job)
  await world.github.merge(number!, head!)
  return ended(world, job, await world.github.read(number!))
}

async function merge(world: World, job: Job): Promise<Next> {
  const { github, workspace } = world
  const paths = (await workspace.changes(job.base!, job.head!)).map(
    ({ path }) => path,
  )
  return until(world, async () => {
    const pr = await github.read(job.pr!)
    const over = ended(world, job, pr)
    if (over !== null) return over
    const checks = checksState(await github.checks(job.head!), paths)
    if (checks.state === 'red')
      return job.returns < RETURNS && pr.head === job.head
        ? sentBack(world, job, checks.names)
        : toOwner(world, job)
    if (checks.state === 'green' && pr.mergeable !== 'UNKNOWN')
      return mergeGreen(world, job, pr)
    return isLate(world, job) ? toOwner(world, job) : null
  })
}

/** The version the site and, for an app fixed by an update, the app have,
 * once it is of a commit with the fix and the site works. */
async function liveVersion(world: World, job: Job, byUpdate: boolean) {
  const { workspace, github } = world
  const has = (commit: string) => workspace.isAncestor(job.merge!, commit)
  const version = await world.live()
  const commit = /-([\da-f]{9,40})$/.exec(version ?? '')?.[1]
  if (commit === undefined || !(await has(commit))) return null
  if (!(await world.siteWorks())) return null
  return byUpdate && !(await github.appUpdated(has)) ? null : version
}

/** The suite that runs after the merge, the app's too when it changed. */
async function suiteOf(world: World, job: Job, app: boolean) {
  const has = (commit: string) => world.workspace.isAncestor(job.merge!, commit)
  const said = await Promise.all(
    (app
      ? (['master.yml', 'finder.yml'] as const)
      : (['master.yml'] as const)
    ).map((workflow) => world.github.suiteAfterMerge(workflow, has)),
  )
  if (said.includes('red')) return 'red'
  return said.includes('waiting') ? 'waiting' : 'green'
}

async function confirm(world: World, job: Job): Promise<Next> {
  const paths = (await world.workspace.changes(job.base!, job.fix!)).map(
    ({ path }) => path,
  )
  const app = paths.some((path) => path.startsWith('packages/finder/'))
  const byUpdate =
    (job.client === 'phone' || job.client === 'tv') && !job.native && app
  return until(world, async () => {
    // GitHub made the merge, and the suite may have run on a newer one: a
    // clone without the two finds the fix in no commit.
    await world.workspace.fetch()
    const suite = await suiteOf(world, job, app)
    if (suite === 'green') job.version = await liveVersion(world, job, byUpdate)
    if (job.version !== null) {
      job.phase = job.native ? 'release' : 'fixed'
      return 'on'
    }
    if ((suite === 'red' || isLate(world, job)) && !job.told) {
      await tell(world, job.failure, 'investigating', ['owner'])
      job.told = true
    }
    // Hers to repair: a later run looks for a green suite again.
    return suite === 'red' ? 'later' : null
  })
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

/** The version that has the fix, as the client that failed says its own. The
 * app says its version code, and keeps it when the fix goes out without an
 * APK: the suffix says how it did, and only a later code comes after it. */
async function fixedIn({ workspace }: World, job: Job): Promise<string> {
  if (job.client !== 'phone' && job.client !== 'tv') return job.version!
  const { code } = JSON.parse(
    await workspace.git('show', `${job.merge}:${VERSION_FILE}`),
  ) as { code: number }
  if (job.head !== job.fix) return String(code)
  const app = (await workspace.changes(job.base!, job.fix!)).some(({ path }) =>
    path.startsWith('packages/finder/'),
  )
  return `${code}+${app ? 'update' : 'site'}`
}

async function settle(world: World, job: Job): Promise<Next> {
  await asked(
    world,
    'state',
    String(job.failure),
    'fixed',
    '--version',
    await fixedIn(world, job),
    '--tell',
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
  // Taken up after its merge, whose commit the clone may not have yet.
  if (job.merge !== null) await world.workspace.fetch()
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
  {
    failure,
    report,
    client,
    code,
    vouched,
  }: Pick<Job, 'failure' | 'report' | 'client' | 'vouched'> & { code: string },
  now: number,
): Job => ({
  failure,
  report,
  client,
  vouched,
  phase: 'investigating',
  branch: `routine/failure-${failure}-${now.toString(36)}`,
  tries: 0,
  returns: 0,
  feedback: null,
  base: null,
  fix: null,
  proof: null,
  native: false,
  screens: [],
  title: `Reported failure ${failure}: fix ${code}`,
  body: '',
  head: null,
  pr: null,
  since: now,
  merge: null,
  version: null,
  told: false,
})
