// The Lembrete [reminder] (#580, map #457): a Session whose last activity
// was on day D is due on D+1, or until D+3 when the sender missed a day.
// Each Presente without a reaction in the Feedback gets one per Session,
// ever (`reminded:` in the Session file). With a film (tonight's or the
// Feedback's), every such Presente: "Como foi <filme>?", to the Como foi
// page. Without one, only the Donos among the Presentes: "O que vocês
// viram ontem?", to Contar como foi. "Não vimos nada" is skipped.

import { Effect } from 'effect'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  type YamlMapping,
} from '../../data/yaml.ts'
import { readPeople } from '../../people/people.ts'
import {
  isOpen,
  sessionAttendees,
  sessionVersions,
  shownFilms,
  storedTonight,
} from '../../sessions/file.ts'
import { quietSessions } from '../../sessions/quiet.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'
import {
  notifiedIn,
  type Notification,
  type NotificationKind,
} from '../Notification.ts'
import { displayTitleSql } from '../../catalog/title.ts'

const NAME = 'reminder'
const FIELD = 'reminded'

/** The Presentes who reacted in the Feedback. */
const reacted = (front: YamlMapping): ReadonlySet<string> => {
  const feedback = front.get('feedback')
  const list = isMapping(feedback) ? feedback.get('reactions') : null
  return new Set(
    (isSequence(list) ? list : [])
      .filter(isMapping)
      .map((r) => pyStrValue(r.get('person') ?? null)),
  )
}

/** The film's title as some version's screen has it, else the Catalog's,
 * else its IMDb id. */
const filmTitle = (front: YamlMapping, film: string) =>
  Effect.gen(function* () {
    for (const version of sessionVersions(front))
      for (const shown of shownFilms(version))
        if (shown.id === film && shown.title !== null) return shown.title
    const row = yield* (yield* Sqlite).read((db) =>
      db.get(
        `SELECT ${displayTitleSql('filmes')} AS titulo FROM filmes WHERE id = ?`,
        film,
      ),
    )
    return row === undefined ? film : String(row['titulo'])
  })

/** The film the Session is about: the Feedback's, or tonight's while it
 * is open; null without one. */
const sessionFilm = (front: YamlMapping) =>
  Effect.gen(function* () {
    if (!isOpen(front)) {
      const chosen = front.get('chosen')
      const id = pyStrValue(chosen ?? null)
      return { id, title: yield* filmTitle(front, id) }
    }
    const tonight = storedTonight(front)
    return tonight === null ? null : { id: tonight.film, title: tonight.title }
  })

const toldNothing = (front: YamlMapping): boolean =>
  !isOpen(front) && !pyTruthy(front.get('chosen') ?? null)

const sessionReminders = (
  id: string,
  front: YamlMapping,
  owners: ReadonlySet<string>,
) =>
  Effect.gen(function* () {
    if (toldNothing(front)) return []
    const skip = new Set([...reacted(front), ...notifiedIn(front, FIELD)])
    const film = yield* sessionFilm(front)
    return sessionAttendees(front)
      .filter((p) => !skip.has(p) && (film !== null || owners.has(p)))
      .map((person): Notification => ({
        kind: NAME,
        session: id,
        person,
        ...(film === null
          ? {
              title: 'O que vocês viram ontem?',
              body: 'Conte como foi a Sessão',
              target: 'tell',
            }
          : {
              title: `Como foi ${film.title}?`,
              body: 'Dá a nota em 1 toque',
              target: 'quickReaction',
            }),
        tag: `${NAME}:${id}`,
      }))
  })

export const reminder: NotificationKind = {
  name: NAME,
  field: FIELD,
  due: (today) =>
    Effect.gen(function* () {
      const owners = new Set(
        (yield* readPeople).filter((p) => p.owner).map((p) => p.slug),
      )
      const due: Notification[] = []
      for (const { id, frontmatter } of yield* quietSessions(today, 1, 3))
        due.push(...(yield* sessionReminders(id, frontmatter, owners)))
      return due
    }),
}
