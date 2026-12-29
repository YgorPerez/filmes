// What runs beside a secret, in a workflow or on the owner's PC, is code the routine may not change (#2933): a fix
// merges with nobody reading it. The entries come from the workflows themselves, so a new step or a new import that
// reopens the way fails here.

import { createRequire } from 'node:module'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseSync } from 'vite-plus'
import { expect, test } from 'vite-plus/test'
import { changeProblems } from './gate.ts'
import { OWN } from './own-code.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
// The routine compares repository paths in git's slash-separated form.
const repositoryPath = (file: string) =>
  relative(ROOT, file).split(sep).join('/')
const WORKFLOWS = join(ROOT, '.github/workflows')

// The engine's: nothing here has it.
const { parse } = createRequire(join(ROOT, 'packages/engine/package.json'))(
  'yaml',
) as { parse: (text: string, options: object) => unknown }

type Step = {
  run?: string
  uses?: string
  env?: Record<string, string>
  with?: Record<string, unknown>
  'working-directory'?: string
}
type Job = {
  needs?: string | string[]
  steps?: Step[]
  permissions?: Record<string, string>
  defaults?: { run?: { 'working-directory'?: string } }
}

const jobs = readdirSync(WORKFLOWS).flatMap((file) => {
  const workflow = parse(readFileSync(join(WORKFLOWS, file), 'utf8'), {
    merge: true,
  }) as { permissions?: object; jobs: Record<string, Job> }
  // A job that says nothing of its token has this one.
  if (JSON.stringify(workflow.permissions) !== '{"contents":"read"}')
    throw new Error(`${file}: the token of a job has to be read-only`)
  return Object.entries(workflow.jobs).map(([name, job]) => ({
    name: `${file} ${name}`,
    job,
    needs: [job.needs ?? []].flat().map((needed) => `${file} ${needed}`),
  }))
})

// `needs.secrets` is a job of that name.
const hasSecret = (job: Job) =>
  /(?<!needs\.)\bsecrets\./.test(JSON.stringify(job))
const writes = ({ permissions = {} }: Job, what?: readonly string[]) =>
  Object.entries(permissions).some(
    ([name, access]) => access === 'write' && (what?.includes(name) ?? true),
  )

/** The jobs that hold a secret of the repository or a token that writes. */
const holding = jobs.filter(
  ({ job }) => job.steps !== undefined && (hasSecret(job) || writes(job)),
)

/** What the jobs that publish are made from, however far back. The ones that
 * only write an issue or a comment take words from the others, never code. */
const feeding = (() => {
  const names = new Set<string>()
  const queue = holding.filter(
    ({ job }) => hasSecret(job) || writes(job, ['contents', 'packages']),
  )
  for (const { needs } of queue)
    for (const next of jobs.filter(({ name }) => needs.includes(name))) {
      if (names.has(next.name)) continue
      names.add(next.name)
      queue.push(next)
    }
  return jobs.filter(({ name }) => names.has(name))
})()

/** The steps of a job that read a cache, which a job of merged code may have
 * filled. */
const cachesOf = ({ steps = [] }: Job) =>
  steps.flatMap(({ uses = '', with: given = {} }) => {
    const reads =
      /^(actions\/cache|gradle)/.test(uses) ||
      ('cache' in given && given.cache !== false) ||
      // These two have one unless told not to.
      (uses.startsWith('actions/setup-go') && given.cache !== false) ||
      (/setup-buildx/.test(uses) && given['cache-binary'] !== false) ||
      /type=gha/.test(JSON.stringify(given))
    return reads ? [uses] : []
  })

/** The scripts a job runs with `node`, from the repository's root. */
const scriptsOf = ({ steps = [], defaults }: Job) =>
  steps.flatMap(({ run = '', ...step }) => {
    const folder =
      step['working-directory'] ?? defaults?.run?.['working-directory']
    return [...run.matchAll(/\bnode (\S+\.[cm]?[jt]s)\b/g)].map(([, script]) =>
      repositoryPath(resolve(ROOT, folder ?? '.', script!)),
    )
  })

/** What this PC runs beside its logins and keys: the routine, from the
 * owner's own checkout, the release and the scripts of the deploy; and the
 * builds' configs. */
const HERE = [
  'frontend/scripts/routine/main.ts',
  'frontend/scripts/failures.ts',
  'frontend/scripts/mcp-token.ts',
  'frontend/scripts/site-login.ts',
  'frontend/scripts/finder-release.ts',
  'packages/finder/distribution/channels.ts',
  'frontend/scripts/app-map.ts',
  'frontend/scripts/vps.ts',
  'frontend/scripts/db-publish.ts',
  'frontend/scripts/db-pull.ts',
  'frontend/scripts/catalog-store.ts',
  'frontend/scripts/cloudflare.ts',
  'frontend/vite.config.ts',
  'packages/finder/app.config.ts',
]
/** The site over the fixture, which `pnpm failures play` starts, and only
 * when someone types it. */
const BY_HAND = 'frontend/scripts/failure-site.ts'

const PACKAGES = new Map(
  ['frontend', 'packages/engine', 'packages/finder', 'packages/mcp-server'].map(
    (folder) => {
      const { name, exports } = JSON.parse(
        readFileSync(join(ROOT, folder, 'package.json'), 'utf8'),
      ) as { name: string; exports?: Record<string, string> }
      return [name, { folder, exports }] as const
    },
  ),
)

/** Where an import of ours points, without its extension perhaps. */
function pathOf(specifier: string, from: string) {
  if (specifier.startsWith('.')) return resolve(dirname(from), specifier)
  if (specifier.startsWith('#/'))
    return join(ROOT, 'frontend/src', specifier.slice(2))
  const name = specifier.split('/').slice(0, 2).join('/')
  const ours = PACKAGES.get(name)
  if (ours === undefined) return undefined
  const inside = `.${specifier.slice(name.length)}`
  return join(ROOT, ours.folder, ours.exports?.[inside] ?? inside)
}

/** The file of ours an import names, or undefined for a dependency. */
function fileOf(specifier: string, from: string) {
  const path = pathOf(specifier, from)
  if (path === undefined) return undefined
  const found = ['', '.ts', '.tsx', '.js', '/index.ts']
    .map((end) => path + end)
    .find((file) => existsSync(file) && statSync(file).isFile())
  if (found === undefined) throw new Error(`${from}: what is ${specifier}?`)
  return found
}

/** What a file loads as it runs: a type alone loads nothing. */
function loadedBy(file: string) {
  if (!/\.[cm]?[jt]sx?$/.test(file)) return []
  const text = readFileSync(file, 'utf8')
  const { module } = parseSync(file, text)
  const statements = [...module.staticImports, ...module.staticExports]
    .map(({ start, end }) => text.slice(start, end))
    .filter((said) => !/^(import|export) type\b/.test(said))
    .map((said) => /(?:from|import)\s*['"]([^'"]+)['"]/.exec(said)?.[1])
  const dynamic = module.dynamicImports.map(
    ({ moduleRequest: { start, end } }) =>
      /^['"](.+)['"]$/.exec(text.slice(start, end))?.[1],
  )
  return [...statements, ...dynamic].flatMap((said) => {
    const found = said === undefined ? undefined : fileOf(said, file)
    return found === undefined || found.split(sep).includes('node_modules')
      ? []
      : [found]
  })
}

function loaded(entries: readonly string[]) {
  const by = new Map<string, string>()
  const queue = entries.map((entry) => join(ROOT, entry))
  for (const file of queue)
    for (const next of loadedBy(file)) {
      const name = repositoryPath(next)
      if (by.has(name) || name === BY_HAND) continue
      by.set(name, repositoryPath(file))
      queue.push(next)
    }
  return by
}

const allowed = (path: string) =>
  !changeProblems([{ status: 'M', mode: '100644', path, added: '' }]).some(
    (problem) => problem.startsWith(path),
  )

test('nothing that runs beside a secret loads a file the routine may change', () => {
  const entries = [...holding.flatMap(({ job }) => scriptsOf(job)), ...HERE]
  expect(entries).toContain('frontend/scripts/vps.ts')
  expect(entries).toContain('frontend/scripts/app-update.ts')
  const found = loaded(entries)
  expect(found.size).toBeGreaterThan(20)
  expect(
    [...entries.map((entry) => [entry, 'a workflow']), ...found]
      .filter(([path]) => allowed(path!))
      .map(([path, by]) => `${path} <- ${by}`),
  ).toEqual([])
})

test('the owner hears of a change to anything the routine loads', () => {
  const own = [
    'frontend/scripts/routine/main.ts',
    'frontend/scripts/failures.ts',
  ]
  expect(
    [...loaded(own).keys()].filter(
      (path) =>
        !OWN.some((ours) => path === ours || path.startsWith(`${ours}/`)),
    ),
  ).toEqual([])
})

test('a job with a secret builds and tests nothing', () => {
  expect(holding.map(({ name }) => name)).toContain('deploy.yml image')
  for (const { name, job } of holding)
    for (const { run = '' } of job.steps!)
      expect([name, /\b(pnpm|npx|expo|vp|gradlew)\b/.exec(run)?.[0]]).toEqual([
        name,
        undefined,
      ])
})

test('neither it nor a job it is made from takes anything from a cache, which merged code may have filled', () => {
  expect(feeding.map(({ name }) => name)).toEqual(
    expect.arrayContaining([
      'deploy.yml build',
      'app-update.yml export',
      'pc-service.yml linux',
      'pr.yml auto-fix',
    ]),
  )
  expect(
    [...holding, ...feeding].flatMap(({ name, job }) =>
      cachesOf(job).map((cache) => `${name}: ${cache}`),
    ),
  ).toEqual([])
})

/** A file that decides who may do something: it reads who asks, defines what
 * every call goes through, compares a signature or refuses someone. */
const CHECKS =
  /\bownSignIn\b|\btriedPin\b|timingSafeEqual|createMiddleware\(|createCsrfMiddleware\(|headers\.get\(\s*'(?:authorization|cookie|origin)'|asserts owner|, 40[13]\)|\(\s*40[13]\b|status: 40[13]\b/

test('a file with an access check of its own is the owner’s to change', () => {
  const found = ['frontend/src', 'frontend/server', 'packages/engine/src']
    .flatMap((folder) =>
      readdirSync(join(ROOT, folder), {
        recursive: true,
        encoding: 'utf8',
      }).map((name) => repositoryPath(join(ROOT, folder, name))),
    )
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.|storybook/.test(path))
    .filter((path) => CHECKS.test(readFileSync(join(ROOT, path), 'utf8')))
  expect(found).toContain('frontend/src/content/owner.ts')
  expect(found.length).toBeGreaterThan(20)
  expect(found.filter(allowed)).toEqual([])
})
