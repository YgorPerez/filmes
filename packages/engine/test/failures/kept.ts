import { failure, failures, type RunOptions } from '../../src/index.ts'
import type { Fixture } from '../fixture.ts'

/** Every report kept, the newest first, as an admin reads them: through
 * their Falhas. */
export const keptReports = async (
  f: Fixture,
  admin: RunOptions,
  vars: Record<string, string> = {},
) => {
  const known = await f.ok(failures, vars, admin)
  const each = await Promise.all(
    known.map(({ id }) => f.ok(failure(id), vars, admin)),
  )
  return each.flatMap((one) => one?.reports ?? []).sort((a, b) => b.id - a.id)
}
