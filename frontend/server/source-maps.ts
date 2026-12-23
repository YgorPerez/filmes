import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  utimesSync,
} from 'node:fs'
import { SourceMap, type SourceMapPayload } from 'node:module'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

// The build's source maps, which turn a built file's line into ours for a Relatório de falha (#2929). The image is
// public (ADR 0006), so they go in it sealed with `FILMES_SOURCE_MAPS_KEY`, one file for each built one
// (`scripts/source-maps.ts`), and only the server with the key reads them. Without the key there are none.

/** A source map with our paths from the repository's root, and where each
 * function of ours starts and ends. */
export type BuiltMap = SourceMapPayload & {
  readonly functions: Readonly<
    Record<
      string,
      readonly (readonly [name: string, from: number, to: number])[]
    >
  >
}

/** The app's JavaScript (#2935), from `scripts/app-update.ts`: the one of an
 * update by its id, the one inside an APK by its version code. */
export const appBundle = (key: string) => `finder-${key}.js`

/** One line of a stack trace. */
export type StackFrame = {
  /** From the repository's root, or the built file when no map says. */
  readonly file: string
  readonly line: number
  /** Only of a built file: all its code is on a few lines. */
  readonly column?: number
  readonly name?: string
}

type Opened = { map: SourceMap; functions: BuiltMap['functions'] }

const cipherKey = (secret: string) =>
  createHash('sha256').update(secret).digest()

/** `map`, for whoever has `secret`. The file's `name` is sealed with it. */
export function sealMap(name: string, map: BuiltMap, secret: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', cipherKey(secret), iv)
  cipher.setAAD(Buffer.from(name))
  const text = gzipSync(JSON.stringify(map))
  const sealed = Buffer.concat([cipher.update(text), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), sealed])
}

function openMap(name: string, file: Buffer, secret: string) {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    cipherKey(secret),
    file.subarray(0, 12),
  )
  decipher.setAAD(Buffer.from(name))
  decipher.setAuthTag(file.subarray(12, 28))
  const text = [decipher.update(file.subarray(28)), decipher.final()]
  return JSON.parse(gunzipSync(Buffer.concat(text)).toString()) as BuiltMap
}

const FRAME = /^([\w.$~-]+\.m?js):(\d{1,7}):(\d{1,7})$/
const isBuilt = (file: string) => /^[\w.$~-]+\.m?js$/.test(file)

/** A line of the app's Kotlin or of Java: `a.b.Film$play$1.invoke(Film.kt:12)`.
 * R8 is off, so it is already our own. */
const CLASS_FRAME =
  /^((?:[a-z][\w$]*\.)*)([\w$]+)\.([\w$<>-]+)\(([\w$-]+\.(?:kt|java)):(\d{1,7})\)$/
/** A library of the app's, by the byte in it: `libx.so:4096:name`. */
const LIBRARY_FRAME = /^([\w.$+-]{1,80}\.so):(\d{1,10}):([\w$]{0,60})$/
const KOTLIN = 'packages/finder/modules/finder-device/android/src/main/java/'

/** The function the code is in, without the numbers the compiler gives a
 * lambda, which change with any edit: `Film$play$1.invoke` is `play`. */
const writtenName = (type: string, method: string) =>
  [...type.split('$').slice(1), ...method.split('$')].find(
    (word) =>
      /^[a-z]\w*$/.test(word) && !/^(?:lambda|access|r8|special)$/.test(word),
  )

function nativeFrame(said: string): StackFrame | undefined {
  const [, library, byte, symbol] = LIBRARY_FRAME.exec(said) ?? []
  if (library)
    return {
      file: library,
      line: Number(byte),
      ...(symbol && { name: symbol }),
    }
  const [, folder = '', type = '', method = '', file, line] =
    CLASS_FRAME.exec(said) ?? []
  if (!file) return undefined
  const path = folder.replaceAll('.', '/') + file
  const name = writtenName(type, method)
  return {
    file: folder === 'cloud.temestudo.finder.' ? KOTLIN + path : path,
    line: Number(line),
    ...(name && { name }),
  }
}

/** Finds our line in the maps of `folders`. One for each stack: the app's map
 * is its whole JavaScript, read once for all the lines and then let go. */
function lineFinder(folders: readonly string[], secret?: string) {
  const opened = new Map<string, Opened>()

  function read(name: string) {
    const already = opened.get(name)
    if (already) return already
    const file = folders
      .map((folder) => join(folder, name))
      .find((path) => existsSync(path))
    try {
      if (!secret || !file) return undefined
      const map = openMap(name, readFileSync(file), secret)
      const one = { map: new SourceMap(map), functions: map.functions }
      opened.set(name, one)
      return one
    } catch {
      return undefined
    }
  }

  function find(file: string, line: number, column: number): StackFrame {
    const built = read(file)
    const origin = built?.map.findOrigin(line, column)
    if (!origin || !('fileName' in origin)) return { file, line, column }
    const { fileName, lineNumber, columnNumber } = origin
    // The server is built twice: its map leads to the first build's file.
    if (isBuilt(fileName)) return find(fileName, lineNumber, columnNumber)
    const name = built!.functions[fileName]?.findLast(
      ([, from, to]) => from <= lineNumber && lineNumber <= to,
    )?.[0]
    return { file: fileName, line: lineNumber, ...(name && { name }) }
  }

  return find
}

export function sourceMaps(folders: readonly string[], secret?: string) {
  // The same failure comes again and again, and a map is slow to read.
  const known = new Map<string, StackFrame>()

  /** The frames of ours that `stack` says, each as `file.js:line:column`, or,
   * from the `app`, as its native side says it. */
  return (stack: unknown, app = false): StackFrame[] => {
    if (!Array.isArray(stack)) return []
    const find = lineFinder(folders, secret)
    return stack.slice(0, 12).flatMap((given: unknown) => {
      const said = String(given)
      const native = app && nativeFrame(said)
      if (native) return [native]
      const [, file, line, column] = FRAME.exec(said) ?? []
      if (!file) return []
      const frame = known.get(said) ?? find(file, Number(line), Number(column))
      if (known.size > 1000) known.clear()
      // The map of an APK may come after its first report.
      if (frame.column === undefined) known.set(said, frame)
      return [frame]
    })
  }
}

const WEEK_MS = 7 * 86_400_000

/** Keeps the maps of `built` in `kept` for a week after the last
 * start that had them: a page opened before a deploy, or a report that waited
 * offline, still finds its own. */
export function keepMaps(built: string, kept: string, now = Date.now()) {
  if (!existsSync(built)) return
  mkdirSync(kept, { recursive: true })
  const today = new Date(now)
  for (const name of readdirSync(built)) {
    if (!existsSync(join(kept, name)))
      copyFileSync(join(built, name), join(kept, name))
    utimesSync(join(kept, name), today, today)
  }
  for (const name of readdirSync(kept))
    if (now - statSync(join(kept, name)).mtimeMs > WEEK_MS)
      unlinkSync(join(kept, name))
}
