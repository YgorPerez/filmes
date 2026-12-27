// In how many parts the CI runs the affected tests of the site and of the
// engine (#4260), from how many test files the diff reaches.
//
// It follows the imports as text, without installing anything, so that `plan`
// answers in seconds. The number it gives only says how many machines share
// the work: which tests run is Vitest's `--changed`, in every part, so a file
// counted wrong costs a minute and loses no test.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import type { Plan } from './affected.ts'

/** The most parts of each suite, which the whole suite takes, and how many
 * test files a part has then: about a minute of tests, beside some 40 s that
 * every machine spends on setup. */
export const PARTS = {
  frontend: { most: 4, files: 75 },
  'packages/engine': { most: 3, files: 33 },
} as const
export type Split = keyof typeof PARTS

const SPLITS = Object.keys(PARTS) as Split[]
const SOURCE = /\.[cm]?[jt]sx?$/
const TEST = /\.test\.tsx?$/
const SPECIFIER =
  /(?:\bfrom|\bimport|\brequire)\s*\(?\s*(?:\/\*[^*]*\*\/\s*)?['"]([^'"\n]+)['"]/g

/** The file a specifier names, or `null` for one outside the repository. */
function resolver(root: string, files: ReadonlySet<string>) {
  const packages = new Map<string, Map<string, string>>()
  const exportsOf = (name: string) => {
    let known = packages.get(name)
    if (!known) {
      const file = join(root, 'packages', name, 'package.json')
      const { exports = {} } = existsSync(file)
        ? (JSON.parse(readFileSync(file, 'utf8')) as {
            exports?: Record<string, string>
          })
        : {}
      known = new Map(Object.entries(exports))
      packages.set(name, known)
    }
    return known
  }
  const named = (from: string, specifier: string): string | null => {
    if (specifier.startsWith('.'))
      return posix.join(dirname(from), specifier.replace(/\?.*$/, ''))
    if (specifier.startsWith('#/')) return `frontend/src/${specifier.slice(2)}`
    const [, name, path] = /^@filmes\/([^/]+)(?:\/(.+))?$/.exec(specifier) ?? []
    if (!name) return null
    const target = exportsOf(name).get(path ? `./${path}` : '.')
    return target ? posix.join('packages', name, target) : null
  }
  return (from: string, specifier: string): string | null => {
    const path = named(from, specifier)
    if (path === null) return null
    return (
      ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
        .map((end) => path + end)
        .find((file) => files.has(file)) ?? null
    )
  }
}

/** The test files of the site and of the engine that a change to `changed`
 * reaches. `files` is every file of the repository. */
export function reachedTests(
  root: string,
  files: readonly string[],
  changed: readonly string[],
): string[] {
  const all = new Set(files)
  const resolve = resolver(root, all)
  const importers = new Map<string, string[]>()
  for (const file of files) {
    if (!SOURCE.test(file) || !/^(frontend|packages)\//.test(file)) continue
    for (const [, specifier] of readFileSync(join(root, file), 'utf8').matchAll(
      SPECIFIER,
    )) {
      const imported = resolve(file, specifier!)
      if (imported === null) continue
      const known = importers.get(imported)
      if (known) known.push(file)
      else importers.set(imported, [file])
    }
  }
  const reached = new Set(changed)
  for (const file of reached)
    for (const importer of importers.get(file) ?? []) reached.add(importer)
  return [...reached].filter((file) => TEST.test(file) && all.has(file))
}

/** What reruns every test of the engine, outside the imports: the same
 * triggers as its `vite.config.ts`. */
const WHOLE_ENGINE =
  /^(tests\/fixture\/|config\/|packages\/engine\/src\/rebuild\/schema\/.+\.sql$)/

/** The parts of each suite, as the lists `pr.yml` makes its matrices of. The
 * site has one at least: its last part also runs the small suites. */
export function partsFor(
  plan: Pick<Plan, 'full'>,
  changed: readonly string[],
  reached: readonly string[],
): Record<Split, number[]> {
  const count = (split: Split) => {
    const { most, files } = PARTS[split]
    if (
      plan.full !== null ||
      (split === 'packages/engine' &&
        changed.some((file) => WHOLE_ENGINE.test(file)))
    )
      return most
    const tests = reached.filter((file) => file.startsWith(`${split}/`))
    return Math.min(most, Math.max(1, Math.ceil(tests.length / files)))
  }
  return Object.fromEntries(
    SPLITS.map((split) => [
      split,
      Array.from({ length: count(split) }, (_, i) => i + 1),
    ]),
  ) as Record<Split, number[]>
}
