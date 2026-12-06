// What "Excluir minha conta" (#606) takes out of users.sqlite besides the
// documents (research #590): the Conta and every Acesso to the Pessoas that
// went, her name and e-mail in the `changes` trail, and the message of each
// change that touched only documents that went. Then a row in `erasures`
// per document, by hash, for a restored copy to forget her again, and a
// checkpoint that empties the WAL, so with `secure_delete` (`users-db.ts`)
// her bytes are in no page of the file.

import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Effect } from 'effect'
import { readAccounts, writeAccounts } from './accounts.ts'

/** What a deleted Pessoa is called where she stays: in another Conta's
 * Session, and in the `changes` she wrote. */
export const DELETED_NAME = 'Pessoa excluída'

/** The message of the deletion's own change, without her name. */
export const DELETION_MESSAGE = 'conta excluída'

/** The message of a change about documents that are gone. */
const ERASED_MESSAGE = 'excluído'

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

export interface AccountErasure {
  readonly account: string
  /** Her e-mail, as `changes` signs her writes. */
  readonly email: string
  /** The slugs and names of the Pessoas that went, to scrub from the
   * messages of the changes that stay. */
  readonly words: readonly string[]
  /** The Pessoas that went, by slug. */
  readonly people: readonly string[]
  /** The documents removed. */
  readonly paths: readonly string[]
  /** When, as the `changes` rows have it. */
  readonly at: string
}

/** Every whole-word mention of one of the words, as "Pessoa excluída". */
export const scrubWords = (text: string, words: readonly string[]) =>
  words
    .filter((word) => word !== '')
    .reduce(
      (out, word) =>
        out.replace(
          new RegExp(
            `(?<![\\p{L}\\p{N}_])${word.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?![\\p{L}\\p{N}_])`,
            'gu',
          ),
          DELETED_NAME,
        ),
      text,
    )

/** Her writes lose her name and e-mail; a change about documents that are
 * all gone loses its message; any other names her no more. */
const scrubChanges = (db: DatabaseSync, erasure: AccountErasure) => {
  const removed = new Set(erasure.paths)
  const update = db.prepare(
    'UPDATE changes SET author_name = ?, author_email = ?, message = ? WHERE id = ?',
  )
  for (const row of db
    .prepare(
      'SELECT id, author_name, author_email, message, paths FROM changes WHERE message <> ?',
    )
    .all(DELETION_MESSAGE)) {
    const hers = row['author_email'] === erasure.email
    const paths: unknown = JSON.parse(String(row['paths']))
    const gone =
      Array.isArray(paths) &&
      paths.length > 0 &&
      paths.every((path) => removed.has(String(path)))
    const message = String(row['message'])
    const next = {
      name: hers ? DELETED_NAME : String(row['author_name']),
      email: hers ? '' : String(row['author_email']),
      message:
        hers || gone ? ERASED_MESSAGE : scrubWords(message, erasure.words),
    }
    if (hers || gone || next.message !== message)
      update.run(next.name, next.email, next.message, Number(row['id']))
  }
}

/** Takes the Conta out of users.sqlite, in one transaction, then empties
 * the WAL. */
export const eraseAccountRows = (erasure: AccountErasure) =>
  Effect.gen(function* () {
    yield* writeAccounts((db) => {
      const access = db.prepare('DELETE FROM person_access WHERE person = ?')
      for (const person of erasure.people) access.run(person)
      db.prepare('DELETE FROM person_access WHERE account = ?').run(
        erasure.account,
      )
      db.prepare('DELETE FROM accounts WHERE id = ?').run(erasure.account)
      scrubChanges(db, erasure)
      const record = db.prepare(
        'INSERT INTO erasures (at, account_hash, path_hash) VALUES (?, ?, ?)',
      )
      const account = sha256(erasure.account)
      record.run(erasure.at, account, null)
      for (const path of erasure.paths)
        record.run(erasure.at, account, sha256(path))
    })
    yield* readAccounts((db) => db.exec('PRAGMA wal_checkpoint(TRUNCATE)'))
  })
