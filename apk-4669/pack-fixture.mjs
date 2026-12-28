// Packs what the fixture server needs to run with no checkout and no install:
//   node pack-fixture.mjs <repository, built> <folder to make>
// From the repository only what git tracks, so nothing of a machine goes in;
// besides it, the site's build and the packages the engine imports, as files.
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
const [, , repo, out] = process.argv
const PATHS = [
  'package.json',
  'frontend/package.json',
  'frontend/e2e',
  'scripts',
  'config',
  'tests/fixture',
  'packages/engine/package.json',
  'packages/engine/src',
  'packages/engine/test',
  // The players' own rules, which the check of a pick follows.
  'packages/finder/package.json',
  ':(glob)packages/finder/*.ts',
  ':(glob)packages/finder/*.json',
]
const tracked = execFileSync('git', ['ls-files', '-z', ...PATHS], {
  cwd: repo,
  encoding: 'utf8',
  maxBuffer: 1 << 28,
})
  .split('\0')
  .filter(Boolean)
for (const file of tracked) {
  mkdirSync(dirname(join(out, file)), { recursive: true })
  cpSync(join(repo, file), join(out, file))
}
cpSync(join(repo, 'frontend/.output'), join(out, 'frontend/.output'), {
  recursive: true,
  dereference: true,
})
/** The folder of `name` as `from` finds it: pnpm's links are followed. */
function folderOf(name, from) {
  for (let at = from; ; at = dirname(at)) {
    const folder = join(at, 'node_modules', name)
    if (existsSync(join(folder, 'package.json'))) return realpathSync(folder)
    if (at === dirname(at)) return undefined
  }
}
const read = (folder) =>
  JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
const packed = new Map()
function pack(name, from, optional) {
  const folder = folderOf(name, from)
  if (!folder) {
    if (!optional) throw new Error(`${name} is not installed`)
    return
  }
  const about = read(folder)
  if (packed.has(name)) {
    if (packed.get(name) !== about.version)
      throw new Error(`two versions of ${name}`)
    return
  }
  packed.set(name, about.version)
  cpSync(folder, join(out, 'node_modules', name), {
    recursive: true,
    dereference: true,
    filter: (path) => !path.slice(folder.length).includes('node_modules'),
  })
  for (const one of Object.keys(about.dependencies ?? {}))
    pack(one, folder, false)
  for (const one of Object.keys(about.optionalDependencies ?? {}))
    pack(one, folder, true)
}
const engine = join(realpathSync(repo), 'packages/engine')
for (const name of Object.keys(read(engine).dependencies))
  pack(name, engine, false)
console.log(
  `${tracked.length} tracked files, and the packages`,
  [...packed].map((one) => one.join('@')).join(' '),
)
