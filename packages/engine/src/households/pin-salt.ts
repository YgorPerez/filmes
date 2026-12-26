import type { DatabaseSync } from 'node:sqlite'

/** How long a typed PIN keeps a profile open, on a device and in a browser. */
export const PIN_PROOF_MS = 6 * 60 * 60 * 1000

/** The salt of her PIN, which names it: another PIN has another. Null for a
 * profile without one. */
export const pinSalt = (
  db: Pick<DatabaseSync, 'prepare'>,
  person: string | null,
): string | null => {
  const salt = db
    .prepare('SELECT salt FROM profile_pins WHERE person = ?')
    .get(person)?.['salt']
  return typeof salt === 'string' ? salt : null
}
