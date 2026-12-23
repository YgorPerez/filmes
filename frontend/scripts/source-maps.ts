import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { SourceMapPayload } from 'node:module'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { parseSync, type Plugin } from 'vite-plus'
import { sealMap, type BuiltMap } from '../server/source-maps.ts'
import { closeMap } from './map-box.ts'

// `vp build`'s source maps, taken out of the build before any is written (#2929): the site's files and the image are
// public. With `FILMES_SOURCE_MAPS_KEY`, each goes sealed to `.output/server/source-maps/`, the pages' in `site` and the
// server's in `server`. The deploy's build runs merged code and has no key: with `FILMES_SOURCE_MAPS_FOR`, a public key,
// it closes them to it (`map-box.ts`). With neither the build makes none.

const ROOT = resolve(import.meta.dirname, '../..')
const OUT = resolve(import.meta.dirname, '../.output/server/source-maps')

type Node = { type: string; start: number; end: number } & Record<
  string,
  unknown
>
type Named = [name: string, from: number, to: number]

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'type' in value

/** What a function is called: its own name, or the name it is given. */
function nameOf(node: Node) {
  const named = {
    FunctionDeclaration: node['id'],
    ClassDeclaration: node['id'],
    VariableDeclarator: node['init'] && node['id'],
    MethodDefinition: node['key'],
    Property: node['value'] && node['key'],
  }[node.type]
  if (!isNode(named) || named.type !== 'Identifier') return undefined
  const body = node['init'] ?? node['value']
  // `const x = 3` is no function; `const x = useCallback(() => …)` is.
  if (isNode(body) && !/^(?:Arrow)?Function|^CallExpression$/.test(body.type))
    return undefined
  return String(named['name'])
}

/** The named functions of `code`, the outer ones first. */
function functionsOf(file: string, code: string): Named[] {
  const starts = [0]
  for (let at = code.indexOf('\n'); at >= 0; at = code.indexOf('\n', at + 1))
    starts.push(at + 1)
  const lineAt = (offset: number) =>
    starts.findLastIndex((s) => s <= offset) + 1
  const found: Named[] = []
  const visit = (value: unknown) => {
    if (Array.isArray(value)) for (const item of value) visit(item)
    else if (isNode(value)) {
      const name = nameOf(value)
      if (name) found.push([name, lineAt(value.start), lineAt(value.end)])
      for (const child of Object.values(value)) visit(child)
    }
  }
  visit(parseSync(file, code).program)
  return found
}

/** A source as a report says it: from the repository's root, a package from
 * its name, and the server's first build by its file. */
function sourceName(path: string) {
  if (path.includes('/.nitro/')) return basename(path)
  const [, dependency] = /.*\/node_modules\/(.+)$/.exec(path) ?? []
  return dependency ? `node_modules/${dependency}` : relative(ROOT, path)
}

const OURS = /^(?:frontend|packages)\/.*\.[jt]sx?$/

/** The functions of a file of ours, each file read once. */
function namedFunctions() {
  const known = new Map<string, Named[]>()
  return (path: string, name: string) => {
    if (!OURS.test(name)) return []
    const named =
      known.get(name) ?? functionsOf(path, readFileSync(path, 'utf8'))
    known.set(name, named)
    return named
  }
}

/** `map` as the server reads it, with its sources at `paths`. */
function builtMap(
  map: SourceMapPayload,
  paths: readonly string[],
  functions: ReturnType<typeof namedFunctions>,
): BuiltMap {
  const sources = paths.map(sourceName)
  return {
    version: map.version,
    file: map.file,
    sourceRoot: '',
    mappings: map.mappings,
    sources,
    sourcesContent: [],
    names: [],
    functions: Object.fromEntries(
      sources
        .map((name, i) => [name, functions(paths[i]!, name)] as const)
        .filter(([, named]) => named.length > 0),
    ),
  }
}

/** Metro's map of the app's JavaScript in `file` (#2935). Metro says a source
 * from the workspace's root: `/packages/finder/x.ts`. */
export function builtAppMap(file: string) {
  const map = JSON.parse(readFileSync(file, 'utf8')) as SourceMapPayload
  const paths = map.sources.map((source) => {
    const path = source.replace(/\?.*$/, '')
    return path.startsWith(`${ROOT}/`) ? path : join(ROOT, path)
  })
  return builtMap(map, paths, namedFunctions())
}

type Seal = (name: string, map: BuiltMap) => Buffer

/** How this build leaves its maps, from its environment; undefined for none. */
function sealFrom(env: NodeJS.ProcessEnv): Seal | undefined {
  const { FILMES_SOURCE_MAPS_KEY: secret, FILMES_SOURCE_MAPS_FOR: publicKey } =
    env
  if (secret) return (name, map) => sealMap(name, map, secret)
  return publicKey ? (_, map) => closeMap(map, publicKey) : undefined
}

export const hasSourceMaps = (env = process.env) => sealFrom(env) !== undefined

export function sourceMapFiles(
  env: NodeJS.ProcessEnv = process.env,
  out = OUT,
): Plugin | undefined {
  const seal = sealFrom(env)
  if (!seal) return undefined
  const functions = namedFunctions()
  const sealed = new Map<string, Buffer>()
  return {
    name: 'source-map-files',
    apply: 'build',
    enforce: 'post',
    config: () => ({ build: { sourcemap: 'hidden' } }),
    // After Vite's own, which adds a first line to a chunk that loads others.
    generateBundle: {
      order: 'post',
      handler({ dir = '' }, bundle) {
        for (const [fileName, file] of Object.entries(bundle)) {
          if (fileName.endsWith('.map')) delete bundle[fileName]
          if (file.type !== 'chunk' || !file.map) continue
          const map = file.map as unknown as SourceMapPayload
          const from = dirname(join(dir, fileName))
          // Start splits a file's server functions as `file.ts?…`.
          const paths = map.sources.map((source) =>
            resolve(from, source.replace(/\?.*$/, '')),
          )
          const name = basename(fileName)
          const side = this.environment.name === 'client' ? 'site' : 'server'
          sealed.set(
            join(side, name),
            seal(name, builtMap(map, paths, functions)),
          )
        }
        // The server's own build comes last and empties the folder first.
        if (this.environment.name !== 'nitro') return
        rmSync(out, { recursive: true, force: true })
        for (const side of ['site', 'server'])
          mkdirSync(join(out, side), { recursive: true })
        for (const [name, data] of sealed) writeFileSync(join(out, name), data)
      },
    },
  }
}
