import {
  addReaction,
  readPeople,
  readSession,
  recordedFeedback,
  recordFeedback,
  sharedTurnOf,
  tvSessionRead,
  yamlToJson,
  type Engine,
} from '@filmes/engine'
import { invalid, reply, unavailable } from './app-reply'
import { attendeeSlugs } from './session-link'
import { filmOf } from './imports'

const levels = { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' }

function parseReports(raw: unknown, others: string[]) {
  if (!Array.isArray(raw)) return null
  const reports = new Map<string, string>()
  for (const item of raw as unknown[]) {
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
      !others.includes(person) ||
      reports.has(person) ||
      typeof level !== 'string' ||
      !Object.hasOwn(levels, level)
    )
      return null
    reports.set(person, levels[level as keyof typeof levels])
  }
  return Array.from(reports, ([slug, value]) => slug + '=' + value)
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
  const attendees = attendeeSlugs(yamlToJson(front.get('attendees') ?? null))
  const film = filmOf(front)
  if (
    !film ||
    (body.film !== undefined && body.film !== film.id) ||
    !attendees.includes(person) ||
    sharedTurnOf(front)
  )
    return invalid()
  const owner = token === undefined && front.get('owner') === person
  const others = owner ? attendees.filter((p) => p !== person) : []
  const recorded = await engine.run(recordedFeedback(session))
  if (recorded.exitCode !== 0) return unavailable()
  const told = recorded.output
  const own = told?.reactions.find((r) => r.person === person)
  if (rating === undefined) {
    const people = await engine.run(readPeople)
    if (people.exitCode !== 0) return unavailable()
    const choices = people.output
      .filter(
        (p) =>
          others.includes(p.slug) &&
          !told?.reactions.some((r) => r.person === p.slug),
      )
      .map((p) => ({ person: p.slug, name: p.name }))
    return reply({
      ok: true,
      name: people.output.find((p) => p.slug === person)?.name ?? person,
      film: film.id,
      title: film.title,
      rating: own?.rating ?? null,
      others: told && !told.partial ? [] : choices,
      reports: owner
        ? (told?.reactions.flatMap((r) =>
            r.report ? [{ person: r.person, level: r.report }] : [],
          ) ?? [])
        : [],
    })
  }
  if (
    typeof rating !== 'number' ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 10 ||
    body.film !== film.id
  )
    return invalid()
  const reports = parseReports(body.reports ?? [], others)
  if (!reports) return invalid()
  if (reports.length) {
    if (told && !told.partial) {
      const prior = told.reactions.flatMap((r) =>
        r.report ? [r.person + '=' + levels[r.report]] : [],
      )
      return prior.length === reports.length &&
        reports.every((r) => prior.includes(r)) &&
        own?.rating === rating
        ? reply({ ok: true })
        : invalid()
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
      ...(token === undefined && { author: person }),
    }),
  )
  return saved.exitCode === 0 ? reply({ ok: true }) : invalid()
}
