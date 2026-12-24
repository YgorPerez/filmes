// The shadcn CLI for the web primitives (#2747, ADR 0013): runs `shadcn`
// with the arguments given and, after an `add`, points what it wrote in
// `src/ui/shadcn/` at the house's own modules. The registry's components
// import `cn` from the `cn` package, which merges only Tailwind's own scales;
// here `cn` is the house's `cx` (`src/ui/shadcn/utils.ts`), which knows the
// room's tokens, so the package the CLI installs comes out again.
//
//   pnpm --filter frontend shadcn add <component>
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const FRONTEND = resolve(import.meta.dirname, '..')
const FOLDER = join(FRONTEND, 'src', 'ui', 'shadcn')

/** A generated file's imports, pointed at this folder and the house's `cn`. */
export function localImports(source: string) {
  return source
    .replaceAll(/from ["']cn["']/g, "from './utils'")
    .replaceAll(
      /from ["']#\/ui\/shadcn\/([\w-]+)(?:\.tsx?)?["']/g,
      "from './$1'",
    )
}

function run(command: string, args: readonly string[]) {
  const result = spawnSync(command, args, { cwd: FRONTEND, stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

function main(args: readonly string[]) {
  run('shadcn', args)
  if (args[0] !== 'add' || args.includes('--dry-run')) return
  for (const name of readdirSync(FOLDER)) {
    if (!name.endsWith('.tsx')) continue
    const file = join(FOLDER, name)
    const source = readFileSync(file, 'utf8')
    const local = localImports(source)
    if (local !== source) writeFileSync(file, local)
  }
  const manifest = JSON.parse(
    readFileSync(join(FRONTEND, 'package.json'), 'utf8'),
  ) as { dependencies?: Record<string, string> }
  if (manifest.dependencies?.cn) run('pnpm', ['remove', 'cn'])
}

if (import.meta.main) main(process.argv.slice(2))
