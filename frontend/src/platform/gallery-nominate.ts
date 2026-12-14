import type { NominateFromGalleryCommand } from '#/content/catalog-inputs'
import { authorize, identity, isResult, failureOf } from './form-post'
// The Galeria's Indicação (#567, map #452): a poster's menu lists the open
// Sessions where the logged-in Dono is a Presente, and nominating the film
// for one is #506's `nominateFilm`, as her. The answer says whether the
// film entered, was already on the list (it only gains the "indicado por"
// line), or why the engine refused it. One Session's Votos, nominations
// and redos run one at a time. Server only.

import {
  nominateFilm,
  openSessions,
  readPeople,
  type Engine,
  type ErrorOutput,
  type OpenSession,
} from '@filmes/engine'
import {
  parseNominate,
  type NominateAnswer,
  type NominationSession,
} from '#/content/gallery-nominate'
import { appEngine, logEngineError } from './engine'
import { nominationRefusals } from './nominate'
import type { Viewer } from './gallery-rating'
import { attendeeSlugs, sessionFilms } from './session-fields'
import { oneAtATime } from './session-votes'

/** Her open Sessions as the engine gives them, or null when it fails. */
async function hersOpen(
  engine: Engine,
  person: string,
): Promise<OpenSession[] | null> {
  const open = await engine.run(openSessions, { owner: person })
  if (open.exitCode !== 0) {
    logEngineError(open)
    return null
  }
  return open.output.sessions.filter((s) =>
    new Set(attendeeSlugs(s.attendees)).has(person),
  )
}

/** The open Sessions where `person` is a Presente, the latest first, each
 * with the names of the others; none when the engine fails. */
export async function nominationSessions(
  engine: Engine,
  person: string,
): Promise<NominationSession[]> {
  const [sessions, people] = await Promise.all([
    hersOpen(engine, person),
    engine.run(readPeople),
  ])
  const names = new Map(
    people.exitCode === 0 ? people.output.map((p) => [p.slug, p.name]) : [],
  )
  return (sessions ?? []).map((s) => ({
    id: s.id,
    date: s.date,
    others: attendeeSlugs(s.attendees)
      .filter((slug) => slug !== person)
      .map((slug) => names.get(slug) ?? slug),
  }))
}

function refusalOf(output: ErrorOutput): NominateAnswer {
  const { reason, message } = output.error
  if (reason === 'nomination_refused') return { refused: message }
  logEngineError({ output })
  return { error: failureOf({ output }) }
}

/** Nominates `film` for her open Session `session`. */
async function nominate(
  engine: Engine,
  person: string,
  { session, film }: { session: string; film: string },
): Promise<NominateAnswer> {
  const sessions = await hersOpen(engine, person)
  if (sessions === null) return { error: 'indisponivel' }
  const found = sessions.find((s) => s.id === session)
  if (!found) return { error: 'sessao' }
  const onList = sessionFilms(found.recommendation).some((f) => f.id === film)
  const done = await engine.run(nominateFilm({ session, person, film }), {
    owner: person,
  })
  if (done.exitCode !== 0) return refusalOf(done.output)
  return { nominated: onList ? 'na-lista' : 'entrou' }
}

/** Film → why it would not enter her open Session `session` (#1077), as
 * the Cartaz's sheet marks its search; empty for a Session she is not in. */
export async function nominationCheckAsOwner(
  engine: Engine,
  person: string,
  session: string,
  films: readonly string[],
): Promise<Record<string, string>> {
  const sessions = await hersOpen(engine, person)
  if (!sessions?.some((s) => s.id === session)) return {}
  return nominationRefusals(engine, session, person, films, person)
}

/** `POST /galeria/indicar`: nominates the form's film for the form's
 * Session as the logged-in Dono, who signs the commit, and answers the
 * page's script in JSON. */
export async function nominateFromGalleryAction(
  request: NominateFromGalleryCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const asked = parseNominate(request.data)
  const answer =
    asked === null
      ? ({ error: 'pedido' } as const)
      : await oneAtATime(asked.session, () =>
          nominate(engine, poster.person, asked),
        )
  return { value: answer }
}

/** The Indicação for the app, as the logged-in Dono. */
export const serveNominateFromGallery = async (
  request: NominateFromGalleryCommand,
) => {
  const { owner, origin } = await identity(request.http)
  return nominateFromGalleryAction(request, owner, appEngine(), origin)
}

/** Her open Sessions, for the app. */
export const appNominationSessions = (person: string) =>
  nominationSessions(appEngine(), person)

/** The sheet's check, for the app. */
export const appNominationCheck = (
  person: string,
  session: string,
  films: readonly string[],
) => nominationCheckAsOwner(appEngine(), person, session, films)
