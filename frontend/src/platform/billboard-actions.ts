import {
  billboard,
  answerBillboard,
  readSession,
  tvSessionRead,
  sharedTurnOf,
  type Engine,
  type Billboard,
} from '@filmes/engine'
import {
  billboardText,
  type BillboardMarks,
} from '@filmes/engine/billboard-text'
import { invalid, reply } from './app-reply'
import { redoBillboard } from './billboard-redo'
import { adjustRequest, askedRequest } from './device-request'
import { holding, oneAtATime } from './session-votes'

// A read without a viewer names the Sessão's actual Dono. A turn, the
// chooser and the right to confirm Hoje é este confer no editing rights.
export function billboardEditor(model: Billboard, person?: string) {
  if (
    !person ||
    !model.open ||
    model.tonight?.confirmed ||
    model.kind === 'show' ||
    !model.attendees.some((p) => p.slug === person && p.owner)
  )
    return undefined
  return {
    person,
    version: model.version,
    moods: model.moods,
    choices: model.moodChoices,
    ...(model.askRequest && { presets: model.askRequest.presets }),
    ...(model.removed?.length && {
      removed: model.removed.flatMap((group) =>
        group.films.map(({ id, title }) => ({ id, title, limit: group.text })),
      ),
    }),
  }
}

async function pairedModel(
  engine: Engine,
  id: string,
  person: string,
  token: string,
) {
  const read = await engine.run(tvSessionRead(token, id, person))
  if (
    read.exitCode !== 0 ||
    !read.output.mine ||
    !read.output.canVote ||
    read.output.shared
  )
    return null
  return read.output.billboard
}

async function editable(
  engine: Engine,
  id: string,
  person: string,
  token?: string,
) {
  if (token !== undefined) return pairedModel(engine, id, person, token)
  const read = await engine.run(readSession(id))
  if (
    read.exitCode !== 0 ||
    read.output.frontmatter.get('owner') !== person ||
    sharedTurnOf(read.output.frontmatter)
  )
    return null
  const made = await engine.run(billboard({ session: id }))
  return made.exitCode === 0 ? made.output.billboard : null
}

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function readRatings(attendees: Set<string>, raw: unknown) {
  if (!record(raw)) return null
  const ratings: Record<string, number> = {}
  for (const [slug, rating] of Object.entries(raw)) {
    if (
      !attendees.has(slug) ||
      typeof rating !== 'number' ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 10
    )
      return null
    ratings[slug] = rating
  }
  return ratings
}
function filmMarks(
  model: Billboard,
  position: number,
  id: string,
  swap: boolean,
  ratings: Record<string, number>,
): BillboardMarks {
  const seen = model.attendees
    .map((p) => p.slug)
    .filter((slug) => Object.hasOwn(ratings, slug))
  const swapForSeen = !swap && seen.length > 0 && model.request.unseen
  return {
    position,
    id,
    ratings,
    seen,
    swap: swap || swapForSeen,
    swapForSeen,
    comment: '',
    stars: 0,
  }
}

function marks(model: Billboard, raw: unknown) {
  if (!record(raw)) return null
  const result: BillboardMarks[] = []
  const positions = new Map(model.films.map((f) => [f.id, f.position]))
  const people = new Set(model.attendees.map((p) => p.slug))
  for (const [id, mark] of Object.entries(raw)) {
    const position = positions.get(id)
    if (!position || !record(mark) || typeof mark.swap !== 'boolean')
      return null
    const ratings = readRatings(people, mark.ratings)
    if (!ratings) return null
    result.push(filmMarks(model, position, id, mark.swap, ratings))
  }
  return result.filter((m) => m.swap || m.seen.length)
}

function selection(raw: unknown, allowed: readonly string[]) {
  const names = new Set(allowed)
  if (
    !Array.isArray(raw) ||
    !raw.every((v): v is string => typeof v === 'string' && names.has(v))
  )
    return null
  return [...new Set(raw)]
}

function changedMoods(model: Billboard, chosen: string[]) {
  const current = new Set(model.moods)
  if (chosen.length === current.size && chosen.every((m) => current.has(m)))
    return null
  const next = new Set(chosen)
  return model.moodChoices.filter((m) => next.has(m))
}

function returnedFilms(model: Billboard, raw: unknown) {
  const removed =
    model.removed?.flatMap((group) => group.films.map((f) => f.id)) ?? []
  return selection(raw ?? [], removed)
}

// Generate only the supported Cartaz lines from the current screen. A
// paired device must never supply arbitrary reply text or change the roster.
function textOf(model: Billboard, body: Record<string, unknown>) {
  const films = marks(model, body.marks)
  if (!films) return null
  const chosen = selection(body.moods, model.moodChoices)
  const bringBack = returnedFilms(model, body.bringBack)
  if (!chosen || !bringBack) return null
  const moods = changedMoods(model, chosen)
  if (!films.length && !moods && !bringBack.length) return null
  return billboardText({
    session: model.session,
    version: model.version,
    attendees: model.attendees.map((p) => p.slug),
    films,
    bringBack,
    moods,
    addition: '',
  })
}

async function saveMarks(
  engine: Engine,
  model: Billboard,
  person: string,
  body: Record<string, unknown>,
) {
  const id = model.session
  const text = textOf(model, body)
  if (!text) return invalid()
  const done = await engine.run(answerBillboard({ session: id, text }), {
    owner: person,
  })
  if (done.exitCode !== 0) return invalid()
  if (!done.output.regenerate) return reply({ ok: true })
  const redone = await redoBillboard(engine, person, done.output)
  return redone.exitCode === 0
    ? reply({ ok: true })
    : reply({ error: 'edit_failed' }, 400)
}

export async function editBillboard(
  engine: Engine,
  body: Record<string, unknown>,
  person: string,
  token?: string,
) {
  const id = body.session
  if (typeof id !== 'string' || !/^[\w.-]{1,80}$/.test(id)) return invalid()
  return holding(id, () =>
    oneAtATime(id, async () => {
      const model = await editable(engine, id, person, token)
      if (
        !model ||
        (body.form !== true && model.version !== body.version) ||
        !billboardEditor(model, person)
      )
        return invalid()
      if (body.form === true) return askedRequest(engine, model)
      if (body.guide !== undefined)
        return adjustRequest(engine, model, body, person, token !== undefined)
      return saveMarks(engine, model, person, body)
    }),
  )
}
