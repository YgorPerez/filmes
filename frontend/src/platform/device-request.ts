import { requestGuideOf } from '#/content/request-fields'
import {
  groupLimit,
  mergeReadFields,
  presets,
  readRequest,
  searchCatalog,
  searchFilterItems,
  searchTags,
  sessionRequestEditDraft,
  editSessionRequest,
  stricterRating,
  type Billboard,
  type Engine,
  type SessionRequestEdit,
} from '@filmes/engine'
import type { AskedRequest } from '@filmes/finder/request-guide'
import {
  deviceRequestFields,
  parseSessionEdit,
  type SessionRequestEditForm,
} from '#/content/request-form'
import { SESSION_PARAMS } from '#/content/gallery-search'
import { invalid, reply } from './app-reply'
import { titleCards } from './title-cards'

// Editar o pedido on the phone and the TV (#2980): the current request of a
// Sessão as O que assistir?'s fields, and what the app sends back. A device that
// opened the filled screen sends every field (`whole`), so one it leaves out
// is taken off, as on the site; an older app sends only what it changed, and
// that goes on top of the request (#2359). Who may edit is checked before
// either (`editBillboard`). Server only.

// Neither a sentence nor a Programa may grant membership or change the host.
export const deviceCriteria = [
  'moods',
  'duration',
  'child',
  'year',
  'language',
  'unseen',
  'noSlow',
  'noViolence',
  'noSad',
  'noMoods',
  'onlyMoods',
  'tags',
  'minRating',
  'withPeople',
  'onlyOurs',
  'watchlistOnly',
  'similar',
  'count',
  'panel',
  'filters',
] as const

type Named = readonly (readonly [string, string])[]

/** What finds each value the guide does not list by name. */
const NAMES: Readonly<
  Record<string, (engine: Engine, id: string) => Promise<Named>>
> = {
  people: async (engine, id) => {
    const found = await engine.run(
      searchCatalog({ query: id, kinds: ['person'] }),
    )
    return found.exitCode === 0
      ? found.output.people.map((p) => [p.id, p.label] as const)
      : []
  },
  tags: async (engine, name) => {
    const found = await engine.run(searchTags({ query: name, limit: 8 }))
    return found.exitCode === 0
      ? found.output.tags.map((t) => [t.name, t.label ?? t.name] as const)
      : []
  },
  ...Object.fromEntries(
    (['sagas', 'composers', 'studios'] as const).map((field) => [
      field,
      async (engine: Engine, id: string) => {
        const found = await engine.run(searchFilterItems(field, id))
        return found.exitCode === 0
          ? found.output.map((item) => [item.id, item.label] as const)
          : []
      },
    ]),
  ),
}

/** The names of the films, people, tags and other items the request holds:
 * the app knows only the values its guide lists. */
async function labelsOf(engine: Engine, fields: Record<string, string[]>) {
  const films = fields.parecido ?? []
  const lookups = Object.entries(NAMES).flatMap(([group, find]) => {
    const { include, exclude } = SESSION_PARAMS[group as 'people']
    const values = new Set([
      ...(fields[include] ?? []),
      ...(fields[exclude] ?? []),
      ...((group === 'tags' && fields.tags) || []),
    ])
    return [...values].map((value) =>
      find(engine, value).then((found) => found.filter(([id]) => id === value)),
    )
  })
  const [cards, named] = await Promise.all([
    films.length > 0
      ? titleCards(
          engine,
          null,
          films.map((id) => ({ id })),
        )
      : [],
    Promise.all(lookups),
  ])
  return Object.fromEntries([
    ...cards.map((card) => [card.id, card.title] as const),
    ...named.flat(),
  ])
}

/** The current request of the Sessão, for the app's screen to start with. */
export async function askedRequest(engine: Engine, model: Billboard) {
  const draft = await engine.run(sessionRequestEditDraft(model.session))
  if (draft.exitCode !== 0) return invalid()
  const { attendees: _people, ...asked } = draft.output
  const fields = requestGuideOf(
    asked as SessionRequestEditForm & Pick<typeof asked, 'kind' | 'anime'>,
  )
  return reply({
    ok: true,
    version: model.version,
    fields,
    labels: await labelsOf(engine, fields),
    ...(asked.request && { words: asked.request }),
  } satisfies AskedRequest & { ok: true })
}

async function withPreset(
  engine: Engine,
  model: Billboard,
  body: Record<string, unknown>,
  fields: SessionRequestEdit,
) {
  if (body.preset === undefined) return fields
  if (
    typeof body.preset !== 'string' ||
    !model.askRequest?.presets.includes(body.preset)
  )
    return null
  const listed = await engine.run(presets({ viewer: null }))
  if (listed.exitCode !== 0) return null
  const preset = listed.output.find((p) => p.name === body.preset)
  return preset ? mergeReadFields(fields, preset.fields) : null
}

/** What the device asks: its fields, the Programa's and what its words say.
 * The words the request already has were read when they came: read again,
 * they would bring back what she took off. */
async function requestChanges(
  engine: Engine,
  model: Billboard,
  body: Record<string, unknown>,
  before?: string,
) {
  const form = deviceRequestFields({
    attendees: model.attendees.map((p) => p.slug),
    request: body.request,
    guide: body.guide,
  })
  if (!form) return null
  const parsed = parseSessionEdit(form)
  if ('refused' in parsed) return parsed
  const { attendees: _people, ...fields } = parsed.ok
  const changes = await withPreset(engine, model, body, fields)
  if (!changes) return null
  if (!fields.request || fields.request === before) return { ok: changes }
  const read = await engine.run(
    readRequest({ text: fields.request, fields: deviceCriteria }),
  )
  if (read.exitCode !== 0) return null
  return { ok: mergeReadFields(changes, read.output.request) }
}

const sameServices = (a: SessionRequestEdit, b: SessionRequestEdit) => {
  const listed = ({ onlyOurs }: SessionRequestEdit) =>
    [...(onlyOurs?.services ?? [])].toSorted((x, y) => x - y).join()
  return listed(a) === listed(b)
}

/** The whole request as the app sent it, with what its screen does not
 * show: the ruler it leaves out (`era`), a night without the child's limit
 * and the Casa whose Coleção counts with those services. */
function wholeRequest(
  current: SessionRequestEdit,
  asked: SessionRequestEdit,
): SessionRequestEdit {
  const era = current.panel?.era
  return {
    ...asked,
    panel: {
      ...(era !== undefined && { era }),
      ...asked.panel,
    },
    ...(asked.child === undefined &&
      current.child === false && { child: false as const }),
    ...(sameServices(asked, current) && {
      onlyOurs: current.onlyOurs,
    }),
    exceptions: current.exceptions,
  }
}

/** What an older app changed, on top of the current request. */
function changedRequest(
  current: SessionRequestEdit,
  changes: SessionRequestEdit,
): SessionRequestEdit {
  const edit = mergeReadFields(current, changes)
  return {
    ...edit,
    filters: { ...current.filters, ...changes.filters, ...edit.filters },
    moods: changes.moods.length ? changes.moods : current.moods,
    similar: changes.similar ?? current.similar,
  }
}

/** Saves the request a device sent for the Sessão of `model`. `paired`, a
 * Casa's device: its group's age limit stays. */
export async function adjustRequest(
  engine: Engine,
  model: Billboard,
  body: Record<string, unknown>,
  person: string,
  paired: boolean,
) {
  const before = await engine.run(sessionRequestEditDraft(model.session))
  if (before.exitCode !== 0) return invalid()
  const { attendees, ...current } = before.output
  const whole = body.whole === true
  const changes = await requestChanges(
    engine,
    model,
    body,
    whole ? (current.request ?? undefined) : undefined,
  )
  if (!changes) return invalid()
  // A 200: the app's native side drops the body of a 400 (#2956).
  if ('refused' in changes)
    return whole ? reply({ error: changes.refused }) : invalid()
  const edit = whole
    ? wholeRequest(current, changes.ok)
    : changedRequest(current, changes.ok)
  const limit = await engine.run(groupLimit(attendees))
  if (limit.exitCode !== 0) return invalid()
  const filters = {
    ...edit.filters,
    ...(paired &&
      limit.output && {
        maxAgeRating: stricterRating(
          edit.filters?.maxAgeRating,
          limit.output.maxRating,
        ),
      }),
  }
  const done = await engine.run(
    editSessionRequest(model.session, {
      ...edit,
      version: model.version,
      attendees: undefined,
      filters,
    }),
    { owner: person },
  )
  return done.exitCode === 0 ? reply({ ok: true }) : invalid()
}
