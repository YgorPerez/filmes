// The check of a database file before it goes to the VPS, for `db:publish` and
// the weekly update.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { closeSync, openSync, readSync, statSync } from 'node:fs'

/** The first 16 bytes of every SQLite database file. */
const HEADER = 'SQLite format 3\0'

const sizeOf = (path: string) => {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}

/** The local file's size, after checking it is a whole SQLite database: a
 * `-wal` or `-journal` beside it holds pages the file alone does not. */
export function checkDatabase(file: string) {
  let stat
  try {
    stat = statSync(file)
  } catch {
    throw new Error(`${file} does not exist.`)
  }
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
    if (sizeOf(`${file}${companion}`) > 0)
      throw new Error(
        `${file}${companion} has pages the database does not: close whatever has it open, then publish.`,
      )
  return stat.size
}
