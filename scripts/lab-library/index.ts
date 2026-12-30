import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const limit = 20_000_000_000
export type LibraryEntry = {
  id: string
  path: string
  sha256: string
  bytes: number
  license: string
  source: string
}
export type LibraryManifest = { version: 1; entries: LibraryEntry[] }

class LibraryError extends Error {}

function portable(part: string) {
  return (
    /^[\w-][\w. -]*$/u.test(part) &&
    !/[. ]$/u.test(part) &&
    !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/iu.test(part)
  )
}

function isEntry(value: unknown): value is LibraryEntry {
  if (!value || typeof value !== 'object') return false
  return (
    ['id', 'path', 'license', 'source', 'sha256'].every((key) => {
      const field: unknown = Reflect.get(value, key)
      return typeof field === 'string' && field.trim().length > 0
    }) &&
    'bytes' in value &&
    typeof value.bytes === 'number'
  )
}

export function parseManifest(manifest: unknown): LibraryManifest {
  if (
    !manifest ||
    typeof manifest !== 'object' ||
    !('version' in manifest) ||
    !('entries' in manifest) ||
    manifest.version !== 1 ||
    !Array.isArray(manifest.entries) ||
    !manifest.entries.length
  )
    throw new LibraryError('invalid-manifest')
  const entries: LibraryEntry[] = []
  const ids = new Set<string>()
  const paths = new Set<string>()
  let bytes = 0
  for (const entry of manifest.entries) {
    if (
      !isEntry(entry) ||
      !entry.path.split('/').every(portable) ||
      !/^[a-f0-9]{64}$/u.test(entry.sha256) ||
      !Number.isSafeInteger(entry.bytes) ||
      entry.bytes <= 0
    )
      throw new LibraryError('invalid-entry')
    const path = entry.path.toLowerCase()
    if (ids.has(entry.id) || paths.has(path))
      throw new LibraryError('duplicate-entry')
    entries.push(entry)
    ids.add(entry.id)
    paths.add(path)
    bytes += entry.bytes
    if (bytes > limit) throw new LibraryError('library-too-large')
  }
  return { version: 1, entries }
}

function validate(input: LibraryManifest) {
  const manifest = parseManifest(input)
  // Ordering and attribution edits need no additional copy of the same files.
  const files = manifest.entries
    .map(({ path, sha256, bytes }) => JSON.stringify([path, sha256, bytes]))
    .sort()
  return createHash('sha256').update(files.join('\n')).digest('hex')
}

function cacheRoot() {
  return (
    process.env.FILMES_LAB_LIBRARY ??
    join(homedir(), '.cache', 'filmes', 'lab-library')
  )
}

function checkFile(
  root: string,
  entry: LibraryEntry,
  buffer: Buffer,
  destination?: string,
) {
  let file = root
  for (const part of entry.path.split('/')) {
    file = join(file, part)
    if (lstatSync(file).isSymbolicLink()) throw new LibraryError('linked-file')
  }
  const info = lstatSync(file)
  if (!info.isFile() || info.size !== entry.bytes)
    throw new LibraryError('wrong-size')
  const hash = createHash('sha256')
  const input = openSync(file, 'r')
  let output: number | undefined
  try {
    if (destination) {
      const target = join(destination, entry.path)
      mkdirSync(dirname(target), { recursive: true })
      output = openSync(target, 'wx')
    }
    let remaining = entry.bytes
    while (remaining > 0) {
      const count = readSync(
        input,
        buffer,
        0,
        Math.min(remaining, buffer.length),
        null,
      )
      if (!count) throw new LibraryError('short-read')
      const chunk = buffer.subarray(0, count)
      hash.update(chunk)
      if (output !== undefined) writeFileSync(output, chunk)
      remaining -= count
    }
    if (hash.digest('hex') !== entry.sha256)
      throw new LibraryError('hash-mismatch')
  } finally {
    closeSync(input)
    if (output !== undefined) closeSync(output)
  }
}

function checkFiles(
  manifest: LibraryManifest,
  root: string,
  destination?: string,
) {
  if (!lstatSync(root).isDirectory())
    throw new LibraryError('invalid-directory')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  for (const entry of manifest.entries)
    checkFile(root, entry, buffer, destination)
}

/** Read-only, including on a cold runner. Source is attribution, never a download URL. */
export function verifyLibrary(manifest: LibraryManifest, cache = cacheRoot()) {
  const directory = resolve(cache, validate(manifest))
  checkFiles(manifest, directory)
  return directory
}

function installedBytes(root: string): number {
  const info = lstatSync(root)
  if (!info.isDirectory()) return info.size
  return readdirSync(root).reduce(
    (sum, name) => sum + installedBytes(join(root, name)),
    0,
  )
}

export function installLibrary(
  manifest: LibraryManifest,
  source: string,
  cache = cacheRoot(),
) {
  const directory = resolve(cache, validate(manifest))
  if (existsSync(directory)) return verifyLibrary(manifest, cache)
  mkdirSync(cache, { recursive: true })
  // SQLite releases the cross-process lock even after a killed installer.
  const lock = new DatabaseSync(join(cache, 'install.sqlite'))
  try {
    lock.exec('PRAGMA busy_timeout = 1800000; BEGIN IMMEDIATE')
    if (existsSync(directory)) return verifyLibrary(manifest, cache)
    const staging = join(cache, '.filmes-lab-installing-v1')
    rmSync(staging, { recursive: true, force: true })
    let bytes = manifest.entries.reduce((sum, entry) => sum + entry.bytes, 0)
    for (const name of readdirSync(cache)) {
      if (/^[a-f0-9]{64}$/u.test(name))
        bytes += installedBytes(join(cache, name))
    }
    if (bytes > limit) throw new LibraryError('cache-full')
    mkdirSync(staging)
    try {
      checkFiles(manifest, source, staging)
      renameSync(staging, directory)
    } finally {
      rmSync(staging, { recursive: true, force: true })
    }
    return directory
  } finally {
    lock.close()
  }
}

if (import.meta.main) {
  try {
    const [command, path, source] = process.argv.slice(2)
    const manifest = parseManifest(JSON.parse(readFileSync(path, 'utf8')))
    if (command === 'install' && source)
      console.log(installLibrary(manifest, source))
    else if (command === 'verify') console.log(verifyLibrary(manifest))
    else throw new LibraryError('invalid-command')
  } catch (error) {
    console.error(
      error instanceof LibraryError
        ? error.message
        : error instanceof Error && 'code' in error
          ? error.code
          : 'invalid-input',
    )
    process.exitCode = 1
  }
}
