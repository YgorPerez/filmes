// Which Sessions a viewer may see in the stats: a Dono sees every Session,
// as the app's Sessions list does (#131); any other Pessoa only the ones
// she was among the Presentes of. Without a viewer (a script), the first
// Dono's view.

import { Effect } from 'effect'
import { readPeople } from '../../people/people.ts'
import { Owner } from '../../runtime/Owner.ts'

/** Whether the viewer may see a Session with these Presentes. */
export const sessionAccess = Effect.gen(function* () {
  const viewer = yield* Owner
  const people = yield* readPeople
  const dono =
    viewer === null || people.some((p) => p.slug === viewer && p.owner)
  return (attendees: ReadonlyArray<string>): boolean =>
    dono || (viewer !== null && attendees.includes(viewer))
})
