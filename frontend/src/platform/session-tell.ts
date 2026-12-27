import {
  addReaction,
  feedbackEpisodes,
  listSessions,
  readPeople,
  recordedFeedback,
  recordFeedback,
  tvSessionRead,
  type Engine,
  type SessionSummary,
  type ToldFeedback,
} from '@filmes/engine'
import type {
  TellAnswer,
  TellFilm,
  TellForm,
  TellLevel,
  Told,
} from '@filmes/finder/tell'
import { invalid, reply, unavailable } from './app-reply'
import { appQuickReactionLink } from './imports'
import { sessionFilms } from './session-item'
import { attendeeSlugs } from './session-selection'
import { validRating } from './session-response'
import { titleCards } from './title-cards'

// Contar como foi on the phone and the TV (#2958): `sessao-contar` with `form` reads the whole screen, as the site's
// `/sessoes/<sessao>/contar` has it, and with `told` records it with the engine's `recordFeedback`. A phone signed in
// with a Conta tells it as herself, as the site does; a Casa's device, only for Presentes it may show, each PIN open.
// Without either, the body is the one-film answer of `session-response.ts`, which older apps still send. Server only.

const LEVELS = {
  liked: 'gostou',
  neutral: 'neutro',
  disliked: 'não gostou',
} satisfies Record<TellLevel, string>

const isLevel = (value: unknown): value is TellLevel =>
  typeof value === 'string' && Object.hasOwn(LEVELS, value)
const isFilm = (value: unknown): value is string =>
  typeof value === 'string' && /^tt\d{1,12}$/u.test(value)

/** A film's id, or the value that stands for none. */
const isFilmOr = <None>(none: None, value: unknown): value is string | None =>
  value === none || isFilm(value)

/** The posters of a Sessão's films, by id: the profile’s names, the
 * year and, where the Catálogo has one, the poster. */
export async function tellFilms(
  engine: Engine,
  ids: readonly string[],
): Promise<Readonly<Record<string, TellFilm>>> {
  const cards = await titleCards(
    engine,
    null,
    ids.map((id) => ({ id })),
  )
  return Object.fromEntries(
    cards.map(({ id, title, secondTitle, year, poster }) => [
      id,
      {
        id,
        title,
        ...(secondTitle && { secondTitle }),
        ...(year && { year }),
        ...(poster && { poster }),
      },
    ]),
  )
}

type Session = {
  summary: SessionSummary
  told: ToldFeedback | null
  attendees: string[]
}

type Token = Parameters<typeof tvSessionRead>[0]

/** Whether a Casa's device may show every Presente of the Sessão. */
async function deviceShows(
  engine: Engine,
  session: string,
  person: string,
  token: Token,
) {
  const shown = await engine.run(tvSessionRead(token, session, person))
  return shown.exitCode === 0 && !shown.output.shared
}

const isSession = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w.-]{1,80}$/u.test(value)

/** The Sessão `person` may tell; null when it is not hers, or the Casa may
 * not show one of its Presentes. */
async function sessionOf(
  engine: Engine,
  session: unknown,
  person: string,
  token?: Token,
): Promise<Session | null> {
  if (!isSession(session)) return null
  if (
    token !== undefined &&
    !(await deviceShows(engine, session, person, token))
  )
    return null
  const [listed, told] = await Promise.all([
    engine.run(listSessions),
    engine.run(recordedFeedback(session)),
  ])
  if (listed.exitCode !== 0 || told.exitCode !== 0) return null
  const summary = listed.output.sessions.find((s) => s.id === session)
  const attendees = attendeeSlugs(summary?.attendees)
  return summary && attendees.includes(person)
    ? { summary, told: told.output, attendees }
    : null
}

/** An answer the Feedback holds, as the screen has it. */
const saidOf = (answer: ToldFeedback['reactions'][number], own: boolean) => ({
  ...(answer.rating != null && { rating: answer.rating }),
  ...(answer.report && { level: answer.report }),
  ...(own && { own: true as const }),
})

/** What each Presente answered, as the screen starts. */
function peopleOf(
  { told, attendees }: Session,
  names: ReadonlyMap<string, string>,
  you: string | null,
): TellForm['people'] {
  const answers = new Map(told?.reactions.map((r) => [r.person, r]))
  return attendees.map((person) => {
    const answer = answers.get(person)
    return {
      person,
      name: names.get(person) ?? person,
      ...(person === you && { you: true as const }),
      ...(answer && saidOf(answer, !!told?.partial)),
    }
  })
}

/** In a Sessão of séries, each show's episodes (#523). */
async function showsOf(
  engine: Engine,
  { summary, attendees }: Session,
  shows: readonly string[],
): Promise<Pick<TellForm, 'kind' | 'shows'>> {
  if (summary.kind !== 'show') return {}
  const read = await engine.run(
    feedbackEpisodes({ session: summary.id, shows, attendees }),
  )
  const episodes = read.exitCode === 0 ? Object.entries(read.output.shows) : []
  return {
    kind: 'show',
    shows: Object.fromEntries(
      episodes.map(([show, { start, episodes: all }]) => [
        show,
        {
          ...(start && { start }),
          episodes: all.map(({ episode, code, title }) => ({
            episode,
            label: code === null ? title : `${code} · ${title}`,
          })),
        },
      ]),
    ),
  }
}

/** What starts chosen: what was told, or tonight's film. */
const chosenOf = ({ summary, told }: Session) =>
  told ? told.chosen : (summary.tonight ?? undefined)

type Titled = { id: string; title?: string | null }

/** The films of the screen: the Cartaz's, the ones that left it in a redo,
 * and the one that starts chosen. */
async function filmsOf(
  engine: Engine,
  session: Session,
  shelf: readonly Titled[],
): Promise<Pick<TellForm, 'films' | 'earlier' | 'film'>> {
  const { earlier } = session.summary
  const chosen = chosenOf(session)
  const all: Titled[] = [...shelf, ...earlier]
  if (chosen) all.push({ id: chosen })
  const films = await tellFilms(
    engine,
    all.map((film) => film.id),
  )
  const filmOf = ({ id, title }: Titled) =>
    films[id] ?? { id, title: title ?? id }
  return {
    films: shelf.map(filmOf),
    earlier: earlier.map(filmOf),
    ...(chosen !== undefined && {
      film: chosen === null ? null : filmOf({ id: chosen }),
    }),
  }
}

/** The Como foi link of each Presente but `you` who said nothing yet. */
async function linksOf(session: string, people: TellForm['people']) {
  const links = await Promise.all(
    people
      .filter((p) => !p.you && p.rating === undefined && !p.level)
      .map(async ({ person, name }) => {
        const url = await appQuickReactionLink(session, person)
        return url === null ? [] : [{ person, name, url }]
      }),
  )
  return links.flat()
}

async function readForm(engine: Engine, session: Session, you: string | null) {
  const { summary, told } = session
  const shelf = sessionFilms(summary.recommendation)
  const [people, films, shows] = await Promise.all([
    engine.run(readPeople),
    filmsOf(engine, session, shelf),
    showsOf(
      engine,
      session,
      [...shelf, ...summary.earlier].map((film) => film.id),
    ),
  ])
  if (people.exitCode !== 0) return unavailable()
  const answers = peopleOf(
    session,
    new Map(people.output.map((p) => [p.slug, p.name])),
    you,
  )
  const links = you === null ? [] : await linksOf(summary.id, answers)
  return reply({
    ...(told && !told.partial && { told: true as const }),
    ...shows,
    ...films,
    people: answers,
    ...(told?.upTo && { upTo: told.upTo }),
    ...(links.length > 0 && { links }),
  } satisfies TellForm)
}

function answerOf(raw: unknown): TellAnswer | null {
  if (!raw || typeof raw !== 'object') return null
  const { person, rating, level } = raw as Record<string, unknown>
  if (typeof person !== 'string') return null
  if (validRating(rating) && level === undefined) return { person, rating }
  return isLevel(level) && rating === undefined ? { person, level } : null
}

/** Each answer, or null when one is not: a Presente answers once. */
function answersOf(raw: unknown, attendees: readonly string[]) {
  if (!Array.isArray(raw)) return null
  const left = new Set(attendees)
  const read: TellAnswer[] = []
  for (const item of raw) {
    const answer = answerOf(item)
    if (!answer || !left.delete(answer.person)) return null
    read.push(answer)
  }
  return read
}

/** What the screen sent, or null when it cannot be one: "não vimos nada"
 * takes no answer. */
function toldOf(raw: unknown, attendees: readonly string[]): Told | null {
  if (!raw || typeof raw !== 'object') return null
  const { film, answers: sent, upTo, correct } = raw as Record<string, unknown>
  if (!isFilmOr(null, film) || !isFilmOr(undefined, upTo)) return null
  const answers = answersOf(sent, film === null ? [] : attendees)
  return (
    answers && {
      film,
      answers,
      ...(upTo && { upTo }),
      ...(correct === true && { correct }),
    }
  )
}

/** The answers in the words `recordFeedback` reads. */
const spoken = (answers: readonly TellAnswer[]) => ({
  ratings: answers.flatMap((a) =>
    a.rating === undefined ? [] : [`${a.person}=${a.rating}/10`],
  ),
  reports: answers.flatMap((a) =>
    a.level ? [`${a.person}=${LEVELS[a.level]}`] : [],
  ),
})

/** The comments a correction keeps: the screen shows none. */
const commentsKept = (before: ToldFeedback | null, answers: TellAnswer[]) =>
  (before?.reactions ?? []).flatMap((r) =>
    r.comment !== null && answers.some((a) => a.person === r.person)
      ? [`${r.person}=${r.comment}`]
      : [],
  )

/** The Nota of the profile chosen on the Casa's device, as hers. */
async function signNota(
  engine: Engine,
  session: string,
  { film, answers }: Told,
  person: string,
) {
  const rating = answers.find((a) => a.person === person)?.rating
  if (film !== null && rating !== undefined)
    await engine.run(addReaction({ session, person, film, rating }))
}

/** Records it: as `you`, her Conta; or, on a Casa's device, as the Sessão's
 * own Dono, and then the Nota of the profile chosen there as hers. */
async function record(
  engine: Engine,
  { summary, told: before }: Session,
  told: Told,
  person: string,
  you: string | null,
) {
  const { film, answers, upTo, correct } = told
  const session = summary.id
  const saved = await engine.run(
    recordFeedback({
      session,
      film,
      ...spoken(answers),
      comments: correct ? commentsKept(before, answers) : [],
      ...(upTo && { upTo }),
      ...(correct && { correct }),
    }),
    you === null ? {} : { owner: you },
  )
  if (saved.exitCode !== 0) return invalid()
  if (you === null) await signNota(engine, session, told, person)
  return reply({ ok: true })
}

/** `sessao-contar` with `form` or `told`, as `person`: her Conta, or the
 * profile chosen on the Casa's device `token`. */
export async function sessionTelling(
  engine: Engine,
  body: Record<string, unknown>,
  person: string,
  token?: Token,
) {
  const session = await sessionOf(engine, body.session, person, token)
  if (!session) return invalid()
  const you = token === undefined ? person : null
  if (body.told === undefined) return readForm(engine, session, you)
  const told = toldOf(body.told, session.attendees)
  return told ? record(engine, session, told, person, you) : invalid()
}

/** Whether the body asks for the whole screen. */
export const tellsWhole = (body: Record<string, unknown>) =>
  body.form === true || body.told !== undefined
