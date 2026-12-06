// The Convite [invite] (#585, map #457): a Session's new Presentes learn of
// it at once. When a Dono opens a Session, every Presente; when a Dono adds
// Presentes by Editar Presentes, only those not in the previous version.
// Never the Dono who opened it (`owner:` of the Session) nor the Dono who
// acts, and each Presente once per Session, ever (`invited:` in the
// Session file), so a redo invites no one. "<Dono> abriu uma Sessão com
// você", to the Session link with her chosen. It goes right after the
// Session's commit (`sendSessionInvites`), never from the daily run: an
// invite that did not reach her today is not worth sending tomorrow.

import { Effect } from 'effect'
import { pyStrValue, type YamlMapping } from '../../data/yaml.ts'
import { readPeople } from '../../people/people.ts'
import { Owner } from '../../runtime/Owner.ts'
import {
  isOpen,
  readSession,
  sessionAttendees,
  sessionVersions,
} from '../../sessions/file.ts'
import {
  notifiedIn,
  type Notification,
  type NotificationKind,
} from '../Notification.ts'

const NAME = 'invite'
const FIELD = 'invited'

/** The Presentes of the current version who were not in the previous one
 * (all of them in the first). */
const newcomers = (front: YamlMapping): string[] => {
  const versions = sessionVersions(front)
  const previous = versions.at(-2)
  const before = new Set(
    previous === undefined ? [] : sessionAttendees(previous),
  )
  return sessionAttendees(front).filter((p) => !before.has(p))
}

/** The Convites Session `id` owes now, as the logged-in Dono (`Owner`)
 * acts: none once it is told. */
export const sessionInvites = (id: string) =>
  Effect.gen(function* () {
    const { frontmatter: front } = yield* readSession(id)
    if (!isOpen(front)) return []
    const opener = pyStrValue(front.get('owner') ?? null)
    const actor = (yield* Owner) ?? opener
    const skip = new Set([opener, actor, ...notifiedIn(front, FIELD)])
    const people = yield* readPeople
    const name = people.find((p) => p.slug === actor)?.name ?? actor
    return newcomers(front)
      .filter((person) => !skip.has(person))
      .map((person): Notification => ({
        kind: NAME,
        session: id,
        person,
        title: `${name} abriu uma Sessão com você`,
        body: 'Vote nos filmes de hoje',
        target: 'sessionLink',
        tag: `${NAME}:${id}`,
      }))
  })

export const invite: NotificationKind = {
  name: NAME,
  field: FIELD,
  due: () => Effect.succeed([]),
}
