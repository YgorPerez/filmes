// The keepers of a Pessoa (#518): the `keeper` rows of `person_access`, by
// the Pessoa each keeping Conta is (`self`), which is how the app names a
// Conta without its id or e-mail.

import type { DatabaseSync } from 'node:sqlite'

/** The own Pessoa of each Conta that keeps `person`, by slug. */
export const keepersOf = (db: DatabaseSync, person: string): string[] =>
  db
    .prepare(
      `SELECT a.person FROM person_access pa JOIN accounts a ON a.id = pa.account
       WHERE pa.person = ? AND pa.role = 'keeper' ORDER BY a.person`,
    )
    .all(person)
    .map((row) => String(row['person']))

/** Takes the keeper Conta whose own Pessoa is `keeper` away from `person`;
 * whether it was there. */
export const dropKeeper = (
  db: DatabaseSync,
  person: string,
  keeper: string,
): boolean =>
  db
    .prepare(
      `DELETE FROM person_access WHERE person = ? AND role = 'keeper'
       AND account = (SELECT id FROM accounts WHERE person = ?)`,
    )
    .run(person, keeper).changes > 0
