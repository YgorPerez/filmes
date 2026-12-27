// What the React Compiler skips (#3476). It compiles the site
// (`frontend/vite.config.ts`) and the app (`experiments.reactCompiler` of
// `packages/finder/app.config.ts`), and a function it cannot take it leaves as
// it was, in silence: one that draws again on every change. This runs the
// same plugin, with its defaults, as both do, and reads what it logs. A new
// skip fails; the known ones are in `compiler-skips.json`.
//
// Runs in `pnpm check`:
//   node frontend/lint/compiler-skips.ts
import { globSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import {
  transformSync,
  type NodePath,
  type PluginObj,
  type types,
} from '@babel/core'
import { reactCompilerPreset } from '@vitejs/plugin-react'
import type { LoggerEvent } from 'babel-plugin-react-compiler'
import list from './compiler-skips.json' with { type: 'json' }

const ROOT = resolve(import.meta.dirname, '..', '..')

const SOURCES = [
  'frontend/src/**/*.{ts,tsx}',
  'packages/finder/*.{ts,tsx}',
  'packages/finder/{app,ui}/**/*.{ts,tsx}',
]

/** What neither side compiles: a test, a story and what only the stories use,
 * and the statistics report and the pages of text, which
 * `frontend/vite.config.ts` leaves out on purpose. */
const NOT_COMPILED =
  /\.(?:test|stories)\.tsx?$|\.d\.ts$|^packages\/finder\/story-|^frontend\/src\/(?:platform\/storybook\/|ui\/(?:stats(?:-(?:compare|group|years))?|legal-page|privacy-policy|terms|third-party-notices|tv-guide-page)\.tsx$)/

/** The compiler's directives, at the top of a function or of a file. */
const TURNS_OFF = /^use no (?:memo|forget)$/

const TURNED_OFF = 'A `use no memo` directive turns the compiler off'

const NO_NAME = '(no name)'

/** A `.ts` has no JSX: only a hook in it is compiled. */
const HAS_HOOK = /\buse(?:[A-Z0-9]|\b)/

type Skip = {
  /** From the repository root, with `/`. */
  file: string
  name: string
  line: number
  /** The compiler's own words. */
  reason: string
}

type Place = types.SourceLocation | null | undefined

const placeOf = (at: Place) => (at ? `${at.start.line}:${at.start.column}` : '')

/** The function's name, or the one of what it is given to:
 * `const Row = memo(() => …)` is `Row`. */
function nameOf(fn: NodePath<types.Function>): string {
  if ('id' in fn.node && fn.node.id) return fn.node.id.name
  let at: NodePath | null = fn.parentPath
  while (at?.isCallExpression()) at = at.parentPath
  if (at?.isVariableDeclarator() && at.node.id.type === 'Identifier')
    return at.node.id.name
  return at?.isExportDefaultDeclaration() ? 'default' : NO_NAME
}

/** Why it was skipped; nothing when it was compiled. `off` says that a
 * directive leaves out the whole file, which the compiler does not log. */
function reasonOf(event: LoggerEvent, off: boolean): string | undefined {
  if (event.kind === 'CompileError') {
    const { reason, description } = event.detail
    return description ? `${reason}: ${description}` : reason
  }
  if (event.kind === 'PipelineError') return event.data.split('\n')[0]
  if (event.kind === 'CompileSkip') return TURNED_OFF
  return event.kind === 'CompileSuccess' && off ? TURNED_OFF : undefined
}

function skipsOf(file: string, code: string): Skip[] {
  // By where it starts and by where its body does: the log has either.
  const functions = new Map<string, { name: string; line: number }>()
  let off = false
  const readFile: PluginObj = {
    visitor: {
      Program(program) {
        off = program.node.directives.some(({ value }) =>
          TURNS_OFF.test(value.value),
        )
        program.traverse({
          Function(fn) {
            const found = {
              name: nameOf(fn),
              line: fn.node.loc?.start.line ?? 1,
            }
            functions.set(placeOf(fn.node.body.loc), found)
            functions.set(placeOf(fn.node.loc), found)
          },
        })
      },
    },
  }
  const skips = new Map<unknown, Skip>()
  const logEvent = (_: string | null, event: LoggerEvent) => {
    const reason = reasonOf(event, off)
    if (!reason || !('fnLoc' in event)) return
    const place = placeOf(event.fnLoc)
    const fn = functions.get(place) ?? { name: NO_NAME, line: 1 }
    const before = skips.get(fn)
    if (!before) skips.set(fn, { file, ...fn, reason })
    else if (!before.reason.includes(reason)) before.reason += `; ${reason}`
  }
  transformSync(code, {
    filename: file,
    babelrc: false,
    configFile: false,
    code: false,
    parserOpts: {
      plugins: file.endsWith('x') ? ['typescript', 'jsx'] : ['typescript'],
    },
    plugins: [readFile],
    presets: [
      reactCompilerPreset({ noEmit: true, logger: { logEvent } }).preset,
    ],
  })
  return [...skips.values()]
}

/** Each function of the site and the app the compiler skips. */
export function compilerSkips(root = ROOT): Skip[] {
  return globSync(SOURCES, { cwd: root })
    .map((path) => path.split(sep).join('/'))
    .filter((file) => !NOT_COMPILED.test(file))
    .sort()
    .flatMap((file) => {
      const code = readFileSync(join(root, file), 'utf8')
      return file.endsWith('x') || HAS_HOOK.test(code)
        ? skipsOf(file, code)
        : []
    })
}

/** File, function, and why it may stay or the ticket that takes it out. */
type List = Readonly<Record<string, Readonly<Record<string, string>>>>

/** What to do for the list to say what the compiler skips: nothing when it
 * already does. */
export function offTheList(skips: readonly Skip[], list: List): string[] {
  const added = skips
    .filter(({ file, name }) => list[file]?.[name] === undefined)
    .map(
      ({ file, name, line, reason }) =>
        `${file}:${line} ${name}: the React Compiler skips it now (${reason}). Change the function so that it compiles, or put it in frontend/lint/compiler-skips.json with a reason or a ticket.`,
    )
  const listed = Object.entries(list).flatMap(([file, names]) =>
    Object.entries(names).flatMap(([name, why]) => {
      if (!skips.some((skip) => skip.file === file && skip.name === name))
        return `${file} ${name}: the React Compiler no longer skips it. Take it out of frontend/lint/compiler-skips.json.`
      return why.trim()
        ? []
        : `${file} ${name}: frontend/lint/compiler-skips.json gives neither a reason nor a ticket.`
    }),
  )
  return [...added, ...listed]
}

if (import.meta.main) {
  const skips = compilerSkips()
  for (const [side, folder] of [
    ['The site', 'frontend/'],
    ['The app, and what the site shares with it', 'packages/finder/'],
  ] as const) {
    const there = skips.filter(({ file }) => file.startsWith(folder))
    console.log(`${side}: the React Compiler skips ${there.length}`)
    for (const { file, line, name, reason } of there)
      console.log(`  ${file}:${line} ${name}: ${reason}`)
  }
  const problems = offTheList(skips, list.skips)
  for (const problem of problems) console.error(`[compiler-skips] ${problem}`)
  if (problems.length > 0) process.exit(1)
}
