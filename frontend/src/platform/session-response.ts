import {
  addReaction,
  readPeople,
  readSession,
  recordedFeedback,
  recordFeedback,
  sharedTurnOf,
  tvSessionRead,
  type ToldFeedback,
  type Engine,
} from '@filmes/engine'
import { invalid, reply, unavailable } from './app-reply'
import { attendeesOf, filmOf } from './session-selection'

const levels = { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' }

function reportOf(item: unknown) {
  if (
    !item ||
    typeof item !== 'object' ||
    !('person' in item) ||
    !('level' in item)
  )
    return null
  const { person, level } = item
  if (
    typeof person !== 'string' ||
    typeof level !== 'string' ||
    !Object.hasOwn(levels, level)
  )
    return null
  return { person, value: levels[level as keyof typeof levels] }
}

function parseReports(raw: unknown, others: Set<string>) {
  if (!Array.isArray(raw)) return null
  const reports: string[] = []
  const remaining = new Set(others)
  for (const item of raw as unknown[]) {
    const report = reportOf(item)
    if (!report || !remaining.delete(report.person)) return null
    reports.push(report.person + '=' + report.value)
  }
  return reports
}

// A read and a submission use the same actor and the same confirmed film.
// The Casa authorization includes membership and PIN checks for every attendee.
export async function sessionResponse(
  engine: Engine,
  body: Record<string, unknown>,
  person: string,
  token?: Parameters<typeof tvSessionRead>[0],
) {
  const { session, rating } = body
  if (typeof session !== 'string' || !/^[\w.-]{1,80}$/u.test(session))
    return invalid()
  if (
    token !== undefined &&
    (await engine.run(tvSessionRead(token, session, person))).exitCode !== 0
  )
    return invalid()
  const read = await engine.run(readSession(session))
  if (read.exitCode !== 0) return invalid()
  const front = read.output.frontmatter
  const attendees = attendeesOf(front)
  const film = filmOf(front)
  if (
    !film ||
    (body.film !== undefined && body.film !== film.id) ||
    !attendees.includes(person) ||
    sharedTurnOf(front)
  )
    return invalid()
  const owner = token === undefined && front.get('owner') === person
  const others = new Set(owner ? attendees : [])
  others.delete(person)
  const recorded = await engine.run(recordedFeedback(session))
  if (recorded.exitCode !== 0) return unavailable()
  const told = recorded.output
  const context = {
    session,
    person,
    film,
    owner,
    others,
    told,
    personal: token === undefined,
    previousRating:
      told?.reactions.find((r) => r.person === person)?.rating ?? null,
  }
  if (rating === undefined) return responseView(engine, context)
  if (!validRating(rating) || body.film !== film.id) return invalid()
  return submitResponse(engine, context, rating, body.reports)
}

export function validRating(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 10
  )
}

type ResponseContext = {
  session: string
  person: string
  film: { id: string; title: string }
  owner: boolean
  personal: boolean
  others: Set<string>
  told: ToldFeedback | null
  previousRating: number | null
}

async function submitResponse(
  engine: Engine,
  context: ResponseContext,
  rating: number,
  raw: unknown,
) {
  const { session, person, film, others, told, previousRating, personal } =
    context
  const reports = parseReports(raw ?? [], others)
  if (!reports) return invalid()
  if (reports.length) {
    if (told && !told.partial) {
      return repeatResponse(told, reports, rating, previousRating)
    }
    const saved = await engine.run(
      recordFeedback({
        session,
        film: film.id,
        ratings: [person + '=' + rating + '/10'],
        reports,
      }),
      { owner: person },
    )
    return saved.exitCode === 0 ? reply({ ok: true }) : invalid()
  }
  const saved = await engine.run(
    addReaction({
      session,
      person,
      film: film.id,
      rating,
      ...(personal && { author: person }),
    }),
  )
  return saved.exitCode === 0 ? reply({ ok: true }) : invalid()
}

function repeatResponse(
  told: ToldFeedback,
  reports: string[],
  rating: number,
  previousRating: number | null,
) {
  const prior = told.reactions.flatMap((r) =>
    r.report ? [r.person + '=' + levels[r.report]] : [],
  )
  const matches = new Set(prior)
  return prior.length === reports.length &&
    reports.every((r) => matches.has(r)) &&
    previousRating === rating
    ? reply({ ok: true })
    : invalid()
}

async function responseView(
  engine: Engine,
  { person, film, owner, others, told, previousRating }: ResponseContext,
) {
  const answered = new Set(told?.reactions.map((r) => r.person))
  const people = await engine.run(readPeople)
  if (people.exitCode !== 0) return unavailable()
  const choices = people.output
    .filter((p) => others.has(p.slug) && !answered.has(p.slug))
    .map((p) => ({ person: p.slug, name: p.name }))
  return reply({
    ok: true,
    name: people.output.find((p) => p.slug === person)?.name ?? person,
    film: film.id,
    title: film.title,
    rating: previousRating,
    others: told && !told.partial ? [] : choices,
    reports: owner
      ? (told?.reactions.flatMap((r) =>
          r.report ? [{ person: r.person, level: r.report }] : [],
        ) ?? [])
      : [],
  })
}
