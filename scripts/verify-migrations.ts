#!/usr/bin/env node
// PR CI check for derived-database schema migrations (#1834).
//
// When a PR changes `packages/engine/src/rebuild/schema/**/*.sql`,
// `schema-version.ts`, or `migrations.ts` relative to the base branch:
//
// 1. Validates HEAD's `SCHEMA_VERSION === schemaHash()` and `SCHEMA_MIGRATIONS`.
// 2. If `SCHEMA_VERSION` did not change, stops after validation.
// 3. If no migration connects base's `SCHEMA_VERSION` to HEAD's:
//    - fails closed when `migrations.ts` was modified in the PR (likely a typo
//      or incomplete chain);
//    - otherwise allows the optional-migration fallback and warns that deploy
//      will require `pnpm db:publish --build`.
// 4. Otherwise builds the actual base fixture at the merge base and a fresh
//    fixture at HEAD in parallel, migrates a copy of the base fixture using
//    HEAD's migrations (`copyAndMigrateDatabase`), and compares migrated vs
//    fresh table by table (`compareDatabases`).
//
// Runs on plain Node 24 (erasable TypeScript syntax only):
//   node scripts/verify-migrations.ts [base]

import { execFile, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const FIXTURE_TODAY = '2026-11-20'
const SKIPPED_CONFIG = new Set([
  '__pycache__',
  'local.toml',
  'model-tags.jsonl',
])
const WORKSPACE_NODE_MODULES = ['node_modules', 'packages/engine/node_modules']

const SCHEMA_SQL = /^packages\/engine\/src\/rebuild\/schema\/.*\.sql$/
const SCHEMA_VERSION_FILE = 'packages/engine/src/rebuild/schema-version.ts'
const MIGRATIONS_FILE = 'packages/engine/src/rebuild/migrations.ts'

export type VerifyMigrationsResult =
  | { readonly status: 'skipped'; readonly reason: string }
  | {
      readonly status: 'rebuild_required'
      readonly baseVersion: number
      readonly headVersion: number
      readonly warning: string
    }
  | {
      readonly status: 'verified'
      readonly baseVersion: number
      readonly headVersion: number
      readonly steps: number
    }
  | {
      readonly status: 'failed'
      readonly reason: string
      readonly differences?: ReadonlyArray<string>
    }

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.status !== 0)
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

function runNodeJsonAsync<T>(
  cwd: string,
  code: string,
  args: string[] = [],
): Promise<T> {
  return new Promise((resolvePromise, reject) => {
    execFile(
      process.execPath,
      ['--input-type=module', '-e', code, '--', ...args],
      {
        cwd,
        env: { PATH: process.env.PATH, TZ: process.env.TZ },
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) {
          const detail = `${stdout}\n${stderr}`.trim()
          reject(new Error(detail || error.message))
          return
        }
        const lines = stdout.trim().split('\n').filter(Boolean)
        const last = lines.at(-1)
        if (!last) {
          reject(new Error('node helper printed nothing'))
          return
        }
        try {
          resolvePromise(JSON.parse(last) as T)
        } catch (parseError) {
          reject(parseError)
        }
      },
    )
  })
}

/** Matches `schemaHash()` in `packages/engine/src/rebuild/rebuild.ts`. */
export function computeSchemaHash(tree: string): number {
  const schemaDir = join(tree, 'packages/engine/src/rebuild/schema')
  const compactDir = join(schemaDir, 'compact')
  const sqlFiles = (folder: string) =>
    readdirSync(folder)
      .filter((file) => file.endsWith('.sql'))
      .sort()
  const files = [
    ...sqlFiles(schemaDir).map((file) => join(schemaDir, file)),
    ...sqlFiles(compactDir).map((file) => join(compactDir, file)),
  ]
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(`${relative(schemaDir, file)}\0`)
    hash.update(readFileSync(file))
    hash.update('\0')
  }
  return Number.parseInt(hash.digest('hex').slice(0, 7), 16) || 1
}

function readSchemaVersionFromSource(text: string, label: string): number {
  const match = /export const SCHEMA_VERSION\s*=\s*(\d+)/.exec(text)
  if (!match?.[1])
    throw new Error(`Could not read SCHEMA_VERSION from ${label}.`)
  return Number(match[1])
}

function extractBaseTree(
  repoRoot: string,
  mergeBase: string,
  workspaceRoot: string,
): string {
  const tree = mkdtempSync(join(tmpdir(), 'verify-migrations-base-'))
  const archive = spawnSync(
    'git',
    [
      'archive',
      '--format=tar',
      mergeBase,
      'package.json',
      'packages/engine/package.json',
      'packages/engine/src',
      'config',
      'tests/fixture',
    ],
    {
      cwd: repoRoot,
      maxBuffer: 2 * 1024 * 1024 * 1024,
    },
  )
  const extract = spawnSync('tar', ['-x', '-C', tree], {
    input: archive.stdout,
  })
  if (archive.status !== 0 || extract.status !== 0) {
    rmSync(tree, { recursive: true, force: true })
    throw new Error(
      `could not extract base tree ${mergeBase}: ${archive.stderr.toString('utf8')}`,
    )
  }
  for (const nm of WORKSPACE_NODE_MODULES) {
    const src = join(workspaceRoot, nm)
    const dst = join(tree, nm)
    if (existsSync(src) && !existsSync(dst)) symlinkSync(src, dst)
  }
  return tree
}

/** Builds the fixture database using `tree`'s own engine, schema, config and
 * fixture data, matching `packages/engine/test/global-setup.ts`. */
function buildFixtureDatabase(
  tree: string,
  workDir: string,
  databasePath: string,
): Promise<{ ok: true }> {
  const configDir = join(workDir, 'config')
  const dataDir = join(workDir, 'data')
  mkdirSync(configDir, { recursive: true })
  cpSync(join(tree, 'config'), configDir, {
    recursive: true,
    filter: (path) => !SKIPPED_CONFIG.has(basename(path)),
  })
  cpSync(join(tree, 'tests/fixture/config'), configDir, { recursive: true })
  cpSync(join(tree, 'tests/fixture/dados'), dataDir, { recursive: true })

  const script = `
    import { join } from 'node:path'
    const [tree, configDir, dataDir, databasePath, today] = process.argv.slice(1)
    const { makeEngine, rebuild } = await import(join(tree, 'packages/engine/src/index.ts'))
    const engine = makeEngine({
      FILMES_CONFIG: configDir,
      FILMES_DADOS: dataDir,
      FILMES_CATALOGO: join(tree, 'tests/fixture/catalogo'),
      FILMES_BANCO: databasePath,
      FILMES_HOJE: today,
      FILMES_LOCAL: join(configDir, 'no-local.toml'),
      FILMES_GRAVACOES: join(tree, 'tests/fixture/gravacoes'),
    })
    try {
      const outcome = await engine.run(rebuild)
      if (outcome.exitCode !== 0) {
        console.error(JSON.stringify(outcome.output))
        process.exit(1)
      }
      console.log(JSON.stringify({ ok: true }))
    } finally {
      await engine.dispose()
    }
  `
  return runNodeJsonAsync<{ ok: true }>(tree, script, [
    tree,
    configDir,
    dataDir,
    databasePath,
    FIXTURE_TODAY,
  ])
}

interface HeadMigrationPlan {
  readonly pathLength: number | null
}

function inspectHeadMigrations(
  repoRoot: string,
  baseVersion: number,
  headVersion: number,
): Promise<HeadMigrationPlan> {
  const script = `
    import { join } from 'node:path'
    const [root, baseVersionStr, headVersionStr] = process.argv.slice(1)
    const mod = await import(join(root, 'packages/engine/src/rebuild/migrations.ts'))
    mod.validateMigrations(mod.SCHEMA_MIGRATIONS)
    const path = mod.findMigrationPath(
      Number(baseVersionStr),
      Number(headVersionStr),
      mod.SCHEMA_MIGRATIONS,
    )
    console.log(JSON.stringify({
      pathLength: path === null ? null : path.length,
    }))
  `
  return runNodeJsonAsync<HeadMigrationPlan>(repoRoot, script, [
    repoRoot,
    String(baseVersion),
    String(headVersion),
  ])
}

interface MigrateAndCompareResult {
  readonly steps: number
  readonly sourceVersionAfter: number
  readonly comparison: {
    readonly equal: boolean
    readonly differences: ReadonlyArray<string>
  }
}

function migrateAndCompare(
  repoRoot: string,
  baseDb: string,
  migratedDb: string,
  freshDb: string,
): Promise<MigrateAndCompareResult> {
  const script = `
    import { join } from 'node:path'
    import { DatabaseSync } from 'node:sqlite'
    const [root, baseDb, migratedDb, freshDb] = process.argv.slice(1)
    const mod = await import(join(root, 'packages/engine/src/rebuild/migrations.ts'))
    const result = await mod.copyAndMigrateDatabase({
      source: baseDb,
      destination: migratedDb,
    })
    const checkSrc = new DatabaseSync(baseDb, { readOnly: true })
    const sourceVersionAfter = Number(
      checkSrc.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0,
    )
    checkSrc.close()
    const comparison = mod.compareDatabases(migratedDb, freshDb)
    console.log(JSON.stringify({
      steps: result.steps,
      sourceVersionAfter,
      comparison,
    }))
  `
  return runNodeJsonAsync<MigrateAndCompareResult>(repoRoot, script, [
    repoRoot,
    baseDb,
    migratedDb,
    freshDb,
  ])
}

export async function verifyMigrations({
  repoRoot,
  baseRef,
  workspaceRoot = repoRoot,
  say = (line: string) => console.log(line),
}: {
  readonly repoRoot: string
  readonly baseRef: string
  readonly workspaceRoot?: string
  readonly say?: (line: string) => void
}): Promise<VerifyMigrationsResult> {
  const mergeBase = git(repoRoot, 'merge-base', baseRef, 'HEAD')
  const changedFiles = [
    ...git(repoRoot, 'diff', '--name-only', '--no-renames', mergeBase).split(
      '\n',
    ),
    ...git(repoRoot, 'ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean)

  const relevant = changedFiles.some(
    (file) =>
      SCHEMA_SQL.test(file) ||
      file === SCHEMA_VERSION_FILE ||
      file === MIGRATIONS_FILE,
  )
  if (!relevant) {
    const reason = 'no schema or migration files changed'
    say(`[migrations] Skipped: ${reason}.`)
    return { status: 'skipped', reason }
  }

  const migrationsTouched = changedFiles.includes(MIGRATIONS_FILE)

  try {
    const baseVersion = readSchemaVersionFromSource(
      git(repoRoot, 'show', `${mergeBase}:${SCHEMA_VERSION_FILE}`),
      `${mergeBase}:${SCHEMA_VERSION_FILE}`,
    )
    const headVersion = readSchemaVersionFromSource(
      readFileSync(join(repoRoot, SCHEMA_VERSION_FILE), 'utf8'),
      SCHEMA_VERSION_FILE,
    )
    const headHash = computeSchemaHash(repoRoot)
    if (headVersion !== headHash) {
      return {
        status: 'failed',
        reason: `SCHEMA_VERSION (${headVersion}) does not match schemaHash() (${headHash}).`,
      }
    }

    const plan = await inspectHeadMigrations(repoRoot, baseVersion, headVersion)

    if (baseVersion === headVersion) {
      const reason = `SCHEMA_VERSION unchanged (${headVersion}); migration registry validated`
      say(`[migrations] ${reason}.`)
      return { status: 'skipped', reason }
    }

    if (plan.pathLength === null) {
      if (migrationsTouched) {
        return {
          status: 'failed',
          reason: `migrations.ts changed, but no migration path connects base SCHEMA_VERSION ${baseVersion} to HEAD SCHEMA_VERSION ${headVersion}.`,
        }
      }
      const warning = `Schema changed (${baseVersion} -> ${headVersion}) without a migration in ${MIGRATIONS_FILE}; deploy will require pnpm db:publish --build.`
      say(`[migrations] Warning: ${warning}`)
      return {
        status: 'rebuild_required',
        baseVersion,
        headVersion,
        warning,
      }
    }

    say(
      `[migrations] Proving migration ${baseVersion} -> ${headVersion} (${plan.pathLength} step(s)) against the base fixture...`,
    )
    const baseTree = extractBaseTree(repoRoot, mergeBase, workspaceRoot)
    const work = mkdtempSync(join(tmpdir(), 'verify-migrations-work-'))
    try {
      const baseDb = join(work, 'base.sqlite')
      const migratedDb = join(work, 'migrated.sqlite')
      const freshDb = join(work, 'fresh.sqlite')

      await Promise.all([
        buildFixtureDatabase(baseTree, join(work, 'base-work'), baseDb),
        buildFixtureDatabase(repoRoot, join(work, 'head-work'), freshDb),
      ])

      const outcome = await migrateAndCompare(
        repoRoot,
        baseDb,
        migratedDb,
        freshDb,
      )
      if (outcome.sourceVersionAfter !== baseVersion) {
        return {
          status: 'failed',
          reason: `Migration mutated source base fixture (user_version became ${outcome.sourceVersionAfter}, expected ${baseVersion}).`,
        }
      }
      if (!outcome.comparison.equal) {
        return {
          status: 'failed',
          reason: `Migrated base fixture (${baseVersion} -> ${headVersion}) does not match fresh HEAD fixture.`,
          differences: outcome.comparison.differences,
        }
      }

      say(
        `[migrations] Verified: base fixture (${baseVersion}) migrated in ${outcome.steps} step(s) matches fresh HEAD (${headVersion}) table by table.`,
      )
      return {
        status: 'verified',
        baseVersion,
        headVersion,
        steps: outcome.steps,
      }
    } finally {
      rmSync(baseTree, { recursive: true, force: true })
      rmSync(work, { recursive: true, force: true })
    }
  } catch (error) {
    return {
      status: 'failed',
      reason: error instanceof Error ? error.message : String(error),
    }
  }
}

function summarize(result: VerifyMigrationsResult): string {
  switch (result.status) {
    case 'skipped':
      return `### Schema migrations\n\nSkipped: ${result.reason}.`
    case 'rebuild_required':
      return `### Schema migrations\n\n> [!WARNING]\n> ${result.warning}`
    case 'verified':
      return `### Schema migrations\n\nVerified migration \`${result.baseVersion}\` -> \`${result.headVersion}\` (${result.steps} step(s)): migrated base fixture matches fresh HEAD fixture table by table.`
    case 'failed': {
      const details = result.differences?.length
        ? `\n\n${result.differences.map((d) => `- ${d}`).join('\n')}`
        : ''
      return `### Schema migrations\n\nFailed: ${result.reason}${details}`
    }
  }
}

if (import.meta.main) {
  const baseRef = process.argv[2] ?? 'origin/master'
  const result = await verifyMigrations({ repoRoot: ROOT, baseRef })
  const summary = summarize(result)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  if (result.status === 'rebuild_required' && process.env.GITHUB_ACTIONS)
    console.log(`::warning title=Schema migration missing::${result.warning}`)
  if (result.status === 'failed') {
    console.error(`[migrations] ${result.reason}`)
    for (const diff of result.differences ?? []) console.error(`  - ${diff}`)
    process.exit(1)
  }
}
