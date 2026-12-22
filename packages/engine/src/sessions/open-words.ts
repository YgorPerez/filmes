import { Effect } from 'effect'
import { brTitlesOf, displayTitlesOf } from '../catalog/title.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { listSessions, type SessionSummary } from './directory.ts'
import { presenteName } from './history.ts'

/** What tells one open Session from another in a list (#2822), on a
 * Session of the list. */
interface OpenWords {
  /** Every Presente's name, in the Session's order, as its Cartaz says it. */
  readonly people?: ReadonlyArray<string>
  /** The confirmed film's title, by the rule of `chosenTitle` (#1365);
   * absent before Hoje é este is confirmed. */
  readonly filmTitle?: string
}

const attendeesOf = ({ attendees }: SessionSummary) =>
  Array.isArray(attendees)
    ? attendees.filter((a): a is string => typeof a === 'string')
    : []

/** `sessions` with the words of each open one, in one read of the database
 * whatever their number. The caller passes only Sessions the request may
 * see: whoever sees one reads the names of all its Presentes. When the read
 * fails the list still comes, without the words. */
export const withOpenWords = Effect.fnUntraced(function* (
  sessions: ReadonlyArray<SessionSummary>,
) {
  const open = sessions.filter((s) => s.open)
  const bare: ReadonlyArray<SessionSummary & OpenWords> = sessions
  if (open.length === 0) return bare
  const films = open.flatMap((s) => s.tonight ?? [])
  return yield* (yield* Sqlite)
    .read((db) =>
      Effect.all([
        db.all(
          'SELECT slug, nome FROM pessoas WHERE slug IN (SELECT value FROM json_each(?))',
          JSON.stringify([...new Set(open.flatMap(attendeesOf))]),
        ),
        brTitlesOf(db, films),
        displayTitlesOf(db, films),
      ]),
    )
    .pipe(
      Effect.map(([rows, br, catalog]) => {
        const names = new Map(
          rows.map((r) => [text(r, 'slug'), text(r, 'nome')]),
        )
        return sessions.map((s): SessionSummary & OpenWords => {
          if (!s.open) return s
          const film = s.tonight
          return {
            ...s,
            people: attendeesOf(s).map((slug) => presenteName(slug, names)),
            ...(film !== null && {
              filmTitle:
                br.get(film) ?? s.tonightTitle ?? catalog.get(film) ?? film,
            }),
          }
        })
      }),
      Effect.orElseSucceed(() => bare),
    )
})

/** Every Session the request's Conta sees, as `listSessions`, with the
 * words of the open ones. */
export const listNamedSessions = Effect.flatMap(listSessions, ({ sessions }) =>
  Effect.map(withOpenWords(sessions), (named) => ({ sessions: named })),
)
