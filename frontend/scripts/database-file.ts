// The check of a database file before it goes to the VPS, for `db:publish` and
// the weekly update.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { closeSync, openSync, readSync, statSync } from 'node:fs'

/** The first 16 bytes of every SQLite database file. */
const HEADER = 'SQLite format 3\0'

/** The file's entry, or null when it does not exist. Any other failure is the
 * caller's to hear, by its code. */
function entryOf(path: string) {
  try {
    return statSync(path)
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'ENOENT') return null
    throw new Error(`${path} cannot be read (${code}).`)
  }
}

/** The local file's size, after checking it is a whole SQLite database: a
 * `-wal` or `-journal` beside it holds pages the file alone does not. */
export function checkDatabase(file: string) {
  const stat = entryOf(file)
  if (!stat) throw new Error(`${file} does not exist.`)
  if (!stat.isFile()) throw new Error(`${file} is not a file.`)
  const header = Buffer.alloc(HEADER.length)
  const fd = openSync(file, 'r')
  try {
    readSync(fd, header, 0, HEADER.length, 0)
  } finally {
    closeSync(fd)
  }
  if (header.toString('latin1') !== HEADER)
    throw new Error(`${file} is not a SQLite database.`)
  for (const companion of ['-wal', '-journal'])
    if ((entryOf(`${file}${companion}`)?.size ?? 0) > 0)
      throw new Error(
        `${file}${companion} has pages the database does not: close whatever has it open, then publish.`,
      )
  return stat.size
}
