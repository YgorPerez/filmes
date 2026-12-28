// The last job of the weekly update of the Catálogo (#4080, spec #4075). The
// database `weekly-catalog.ts` built and checked is on the VPS, with the
// private files, and nothing opens it. In the deploy's turn, this one:
//
//   checks that `master`, the live database and the site are as the build
//   found them;
//   swaps the live app onto the database, as `db:publish` does;
//   opens real pages from outside, and goes back when one is slow or wrong;
//   deletes the databases that are neither live nor the previous one;
//   puts the manifest on `master`, alone in its commit.
//
// The Owner allowed that commit and this publication without asking anyone, on
// 2026-12-27, for this workflow alone (AGENTS.md). GitHub starts no workflow
// for a commit made with a job's own token, so it deploys nothing: the image
// reads no manifest, and the next deploy finds a database of its schema.
//
// `.github/workflows/weekly-catalog.yml` runs it from the repository's root:
//
//   WEEKLY_PLAN=<the build's output> GH_TOKEN=… VPS_HOST=… VPS_SSH_KEY=… \
//     node frontend/scripts/weekly-publish.ts
//
// Running the failed job again is safe: a database already live is not swapped
// again, one whose pages opened once is never taken back, and a manifest
// already on `master` is not committed again.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { createHash } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  APP,
  databaseRetentionPlan,
  databaseRollbackPlan,
  databaseSwapPlan,
  type Step,
  type VpsPaths,
  vpsPaths,
} from './deploy-plan.ts'
import { dumpsOf } from './catalog-manifest.ts'
import { duration } from './stopwatch.ts'
import { followThePlan, type Target, targetFrom, type Vps } from './vps.ts'
import {
  dropUnusedScript,
  forgetScript,
  parsePointers,
  planFrom,
  type Pointers,
  pointersScript,
  provenScript,
  settledPointersScript,
  vpsReason,
  weeklyVersion,
  type WeeklyPlan,
} from './weekly-catalog-plan.ts'
import {
  type Env,
  fromRunner,
  kindOf,
  masterSchema,
  must,
  pendingRelease,
  type Phases,
  plainly,
  problemOf,
  spawnTool,
  Stopped,
  stoppedOutput,
  table,
  timed,
  type Tool,
} from './weekly-run.ts'

const MANIFEST = 'config/catalog-versions.json'

// --- the site, from outside --------------------------------------------------

/** Pages people open, each with something only the database puts in it.
 * `/saude` alone answered 200 while a page took too long (2026-12-27). */
const PAGES = [
  ['/', /tt\d{7}/],
  ['/filme/tt0111161', /tt0111161/],
  ['/serie/tt0903747', /tt0903747/],
  ['/nome/Q25191', /Christopher Nolan/],
  ['/explorar?q=matrix', /tt0133093/],
] as const

/** The slowest a page may be, whole. Each takes under a second. */
const PAGE_LIMIT_MS = 8_000

/** The caches of a new app are cold: a page that fails gets 3 more chances,
 * 15 s apart. */
const ROUNDS = 4
const BETWEEN_ROUNDS_MS = 15_000

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** The code of a connection that failed, which `fetch` keeps in the cause. */
function connectionKind(error: unknown) {
  const { cause } = error as { cause?: unknown }
  return kindOf(cause instanceof Error ? cause : error)
}

/** What is wrong with a page, or null. */
async function pageProblem(fetch: Fetch, path: string, has: RegExp) {
  try {
    const page = await fetch(`https://${APP.host}${path}`, {
      cache: 'no-store',
      headers: { 'cache-control': 'no-cache' },
      redirect: 'manual',
      signal: AbortSignal.timeout(PAGE_LIMIT_MS),
    })
    const html = await page.text()
    if (page.status !== 200) return `${path} answered ${page.status}`
    return has.test(html) ? null : `${path} came without what it shows`
  } catch (error) {
    return error instanceof Error && error.name === 'TimeoutError'
      ? `${path} took more than ${PAGE_LIMIT_MS / 1000} s`
      : `${path} did not connect (${connectionKind(error)})`
  }
}

/** Opens the pages one by one, as many rounds as it takes for all of them to
 * be right in the same one; the last problem, or null. */
async function siteProblem({ fetch, wait, say }: Publish) {
  let problem: string | null = null
  for (let round = 1; round <= ROUNDS; round += 1) {
    if (round > 1) await wait(BETWEEN_ROUNDS_MS)
    problem = null
    for (const [path, has] of PAGES) {
      problem = await pageProblem(fetch, path, has)
      if (problem) break
    }
    if (!problem) return null
    say(`${problem} (${round} of ${ROUNDS}).`)
  }
  return problem
}

// --- the manifest on master --------------------------------------------------

/** The name git gives to a file with this text. */
const blobOf = (text: string) =>
  createHash('sha1')
    .update(`blob ${Buffer.byteLength(text)}\0`)
    .update(text)
    .digest('hex')

const LANDING_TRIES = 5

type Gh = (...args: string[]) => ReturnType<Tool>

/** The name of the manifest `master` has, or null when GitHub did not say. */
function blobOnMaster(gh: Gh, file: string) {
  const now = gh(`${file}?ref=master`, '--jq', '.sha')
  return now.status === 0 ? now.stdout.trim() : null
}

type Landing = Record<'manifest' | 'before' | 'message', string>

/** Asks GitHub for the commit; why it was not made, or null. */
function putManifest(
  gh: Gh,
  file: string,
  { manifest, before, message }: Landing,
) {
  const put = gh(
    '--method',
    'PUT',
    file,
    ...['branch=master', `sha=${before}`, `message=${message}`].flatMap(
      (field) => ['-f', field],
    ),
    '-f',
    `content=${Buffer.from(manifest).toString('base64')}`,
    '--silent',
  )
  if (put.status === 0) return null
  const code = /HTTP (\d{3})/.exec(put.stderr)?.[1]
  return code ? `GitHub answered ${code}.` : 'GitHub did not answer.'
}

/** Commits the manifest on top of `master`, whatever else landed there. The
 * API replaces the file only while it is still `before`, so nobody's manifest
 * is lost. Returns why it did not land, or null. */
async function landManifest(
  { env, run, wait }: Publish,
  landing: Landing,
): Promise<string | null> {
  const file = `repos/${env.GITHUB_REPOSITORY}/contents/${MANIFEST}`
  const gh: Gh = (...args) =>
    run('gh', ['api', ...args], {
      env: { PATH: env.PATH, HOME: env.HOME, GH_TOKEN: env.GH_TOKEN },
    })
  const wanted = blobOf(landing.manifest)
  let reason: string | null = ''
  for (let attempt = 1; attempt <= LANDING_TRIES; attempt += 1) {
    if (attempt > 1) await wait(5_000 * attempt)
    const there = blobOnMaster(gh, file)
    // An earlier try may have landed without its answer coming back.
    if (there === wanted) return null
    if (there !== null && there !== landing.before)
      return 'master pins other dumps since the build.'
    reason = putManifest(gh, file, landing)
    if (reason === null) return null
  }
  return reason
}

// --- the run -----------------------------------------------------------------

type Publish = {
  env: Env
  /** This checkout, of the commit the build started from. */
  repo: string
  connect: (target: Target) => Vps
  run: Tool
  fetch: Fetch
  wait: (ms: number) => Promise<void>
  say: (line: string) => void
  summarize: (text: string) => void
  /** Leaves why it stopped for the job that opens the issue. */
  stopped: (reasons: readonly string[]) => void
  paths?: VpsPaths
}

type Report = {
  version?: string
  /** What the site has now, in a sentence. */
  now: string
  phases: Phases
}

function accessOf(env: Env) {
  const target = targetFrom(env)
  if (typeof target === 'string') throw new Stopped(target)
  if (!env.GH_TOKEN || !env.GITHUB_REPOSITORY)
    throw new Stopped('The token that commits the manifest is missing.')
  if (env.GITHUB_REF !== 'refs/heads/master')
    throw new Stopped('Only a run from master publishes.')
  return target
}

/** What may be said of an error. */
const reasonOf = (error: unknown) =>
  error instanceof Stopped ? error.message : kindOf(error)

/** Does what throws the words of a script on the VPS, and keeps the reason. */
function fromVps<T>(does: () => T): T {
  try {
    return does()
  } catch (error) {
    throw new Stopped(vpsReason(error instanceof Error ? error.message : ''))
  }
}

/** A publication under way: what its steps share. */
type Publication = {
  publish: Publish
  report: Report
  phase: ReturnType<typeof timed>
  vps: Vps
  plan: WeeklyPlan
  version: string
  paths: VpsPaths
}

const follow = ({ vps, publish }: Publication, steps: Step[]) =>
  fromVps(() => followThePlan({ steps, vps, say: publish.say }))

const ask = ({ vps }: Publication, script: string): Pointers =>
  plainly(() => parsePointers(fromVps(() => vps.run(script))))

/** Checks that `master` is as the build found it; the name of the manifest it
 * has to replace. */
function manifestToReplace({ publish: { env, repo, run }, plan }: Publication) {
  const git = (...args: string[]) =>
    must(
      run('git', ['-C', repo, ...args], {
        env: { PATH: env.PATH, HOME: env.HOME },
      }),
    ).stdout.trim()
  const schema = masterSchema(git)
  if (schema !== plan.schema)
    throw new Stopped(pendingRelease(schema, plan.schema))
  const start = git('rev-parse', `HEAD:${MANIFEST}`)
  const now = git('rev-parse', `FETCH_HEAD:${MANIFEST}`)
  if (now !== start && now !== blobOf(plan.manifest))
    throw new Stopped(
      'master pins other dumps since the build: run the update again.',
    )
  return start
}

/** Cleaning up never hides why the run stopped. */
function drop({ vps, publish: { say } }: Publication, script: string) {
  try {
    const said = fromVps(() => vps.run(script)).trim()
    if (said) say(said)
  } catch (error) {
    say(
      `The database that failed stays on the VPS until the next run: ${reasonOf(error)}`,
    )
  }
}

/** The swap; when its connection falls the VPS goes on by itself, so what
 * it says is live decides. */
function swap(publication: Publication) {
  const { report, version, paths } = publication
  const { say } = publication.publish
  try {
    follow(publication, databaseSwapPlan({ version, paths }))
  } catch (error) {
    say(`The swap did not end well: ${reasonOf(error)}`)
    report.now =
      'Nobody knows which database the site has: the VPS did not say.'
    const { live } = ask(publication, settledPointersScript(paths))
    if (live === version) {
      say('The connection fell, and the swap ended well.')
      return
    }
    report.now = `The site still has the database ${live}.`
    drop(publication, dropUnusedScript(paths))
    throw error
  }
}

/** Puts the site on the database `back`; `problem` is what the page had. */
function rollBack(publication: Publication, back: string, problem: string) {
  const { report, version, paths } = publication
  const { say } = publication.publish
  say(`${problem}: going back to the database ${back}.`)
  try {
    follow(publication, databaseRollbackPlan({ version: back, paths }))
  } catch (error) {
    say(`Going back did not end well: ${reasonOf(error)}`)
    report.now = `${problem}, and nobody knows whether the site went back to the database ${back}: look at it now.`
    const { live } = ask(publication, settledPointersScript(paths))
    if (live !== back) {
      report.now = `The site has the database ${version}, and going back to ${back} failed: look at it now.`
      throw new Stopped(`${problem}, and going back failed: ${reasonOf(error)}`)
    }
  }
  report.now = `The site went back to the database ${back}.`
}

/** The way back after a page that failed, which always throws. */
async function goBack(
  publication: Publication,
  found: Pointers,
  problem: string,
) {
  const { publish, report, version, paths } = publication
  const alreadyLive = found.live === version
  if (alreadyLive && found.previous === '')
    throw new Stopped(`${problem}, and there is no database to go back to.`)
  rollBack(publication, alreadyLive ? found.previous : found.live, problem)
  drop(
    publication,
    forgetScript({ version, before: alreadyLive ? '' : found.previous }, paths),
  )
  const still = await siteProblem(publish)
  if (still) report.now += ` It is still not well: ${still}.`
  throw new Stopped(`${problem}.`)
}

/** Puts the database live, on a site that is as the build found it. */
async function putLive(publication: Publication, found: Pointers) {
  const { publish, phase, plan } = publication
  if (found.live !== plan.replaces)
    throw new Stopped(
      `The live database is ${found.live}, and this one was checked against ${plan.replaces}: run the update again.`,
    )
  await phase('Open the site before the swap', async () => {
    const problem = await siteProblem(publish)
    if (problem)
      throw new Stopped(
        `The site is not well, and nothing changed: ${problem}.`,
      )
  })
  phase('Swap the database', () => swap(publication))
}

/** Opens the real pages of the new database, and goes back when one fails. */
async function provePages(publication: Publication, found: Pointers) {
  const { publish, phase, vps, version } = publication
  await phase('Open real pages', async () => {
    const problem = await siteProblem(publish)
    if (problem) await goBack(publication, found, problem)
  })
  phase('Mark it as good', () => fromVps(() => vps.run(provenScript(version))))
}

/** Puts the new manifest on `master`, in the place of `before`. */
async function pinDumps(
  { publish, plan, version }: Publication,
  before: string,
) {
  const dumps = dumpsOf(plan.manifest)
  const problem = await landManifest(publish, {
    manifest: plan.manifest,
    before,
    message: `Weekly catalog: pin the dumps of ${dumps['title.basics.tsv.gz']?.date ?? 'the week'}\n\nThe database ${version} is live with them.`,
  })
  if (!problem) return
  // Its log is where the new manifest is, for a hand to commit it.
  publish.say(
    `The manifest that did not land: ${JSON.stringify(JSON.parse(plan.manifest))}`,
  )
  throw new Stopped(
    `${problem} The new database is live and stays, and master still pins the dumps of the one before. Run the failed job again.`,
  )
}

async function publishDatabase(publish: Publish, report: Report) {
  const { env, connect, say, paths = vpsPaths() } = publish
  const phase = timed(say, report.phases)
  const target = accessOf(env)
  const plan = plainly(() => planFrom(env.WEEKLY_PLAN))
  const version = plainly(() => weeklyVersion(env.GITHUB_RUN_ID))
  report.version = version
  const vps = connect(target)
  const publication = { publish, report, phase, vps, plan, version, paths }

  const before = phase("Look at master's schema and manifest", () =>
    manifestToReplace(publication),
  )
  const found = phase('Ask which database is live', () =>
    ask(publication, pointersScript()),
  )
  const alreadyLive = found.live === version
  if (!alreadyLive) await putLive(publication, found)
  report.now = `The site has the database ${version}.`

  // Its pages opened in an earlier try, which went on to delete the database
  // to go back to after this one: only the manifest is left.
  if (alreadyLive && found.proven === version)
    say('Its real pages opened in an earlier try.')
  else await provePages(publication, found)
  phase('Delete the older databases', () =>
    follow(publication, databaseRetentionPlan(paths)),
  )
  await phase('Put the manifest on master', () => pinDumps(publication, before))
}

function reportOf({ now, phases }: Report, problem: string | null) {
  return `${[
    '## Weekly update of the Catálogo, the publication',
    problem ? `The run stopped. ${problem}` : 'It is published.',
    now,
    table(
      ['What', 'How long'],
      phases.map(({ name, ms }) => [name, duration(ms)]),
    ),
  ].join('\n\n')}\n`
}

/** Publishes the database and lands the manifest, and writes the summary
 * whatever happens; whether both went well. */
export async function publishWeekly(publish: Publish): Promise<boolean> {
  const report: Report = { now: 'Nothing was published.', phases: [] }
  let problem: string | null = null
  try {
    await publishDatabase(publish, report)
  } catch (error) {
    problem = problemOf(error, report.phases)
    publish.say(`Stopped. ${problem}`)
  }
  publish.say(report.now)
  if (problem) publish.stopped([problem, report.now])
  publish.summarize(reportOf(report, problem))
  return problem === null
}

if (import.meta.main) {
  const { GITHUB_STEP_SUMMARY, GITHUB_OUTPUT } = process.env
  if (!GITHUB_STEP_SUMMARY || !GITHUB_OUTPUT)
    throw new Error('It runs on GitHub Actions (weekly-catalog.yml).')
  const passed = await publishWeekly({
    env: process.env,
    repo: resolve(import.meta.dirname, '../..'),
    connect: fromRunner,
    run: spawnTool,
    fetch,
    wait: (ms) => new Promise((ready) => setTimeout(ready, ms)),
    say: (line) => console.log(`[weekly] ${line}`),
    summarize: (text) => appendFileSync(GITHUB_STEP_SUMMARY, text),
    stopped: (reasons) => appendFileSync(GITHUB_OUTPUT, stoppedOutput(reasons)),
  })
  if (!passed) process.exitCode = 1
}
