import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import {
  input,
  type Command,
  routeInput,
  submit,
  segment,
  field,
  searchAsked,
} from './form-fields'
import { requestContext, parameter } from '#/platform/form-post'

// The Listas' pages read through these (#596, map #459); the import of the engine's side is inside each handler, so
// the browser bundle never sees it.

/** Her Listas, for `/listas`. */
export const readMyLists = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appMyLists } = await import('#/platform/lists')
    return appMyLists(context.owner)
  })

/** Her Lista in the editor: `'unknown'` for one that is not hers. */
export const readListEditor = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    id: pathSlug((data as { id?: unknown } | null)?.id),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appListEditor } = await import('#/platform/lists')
    return appListEditor(context.owner, data.id)
  })

/** The Lista at `/u/<handle>/lista/<id>`, as the logged-in Pessoa (or
 * nobody) sees it. */
export const readPublicList = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, id } = (data ?? {}) as { handle?: unknown; id?: unknown }
    return { handle: pathSlug(handle), id: pathSlug(id) }
  })
  .handler(async ({ context, data }) => {
    const { appPublicList } = await import('#/platform/lists')
    return appPublicList(data.handle, data.id, context.owner?.person ?? null)
  })

const householdActionInput = input(
  {
    action: 'acao',
    name: 'nome',
    person: 'pessoa',
    key: 'chave',
    username: 'usuario',
    password: 'senha',
  },
  { services: 'servico', debridService: 'servico-debrid' },
)
export type HouseholdActionInput = ReturnType<typeof householdActionInput.read>
export type HouseholdActionCommand = Command<HouseholdActionInput>

const householdCollectionInput = input({
  action: 'acao',
  film: 'filme',
  format: 'formato',
})
export type HouseholdCollectionInput = ReturnType<
  typeof householdCollectionInput.read
>
export type HouseholdCollectionCommand = Command<HouseholdCollectionInput>

export const householdListInput = input({
  action: 'acao',
  film: 'filme',
  back: 'volta',
})
export type HouseholdListInput = ReturnType<typeof householdListInput.read>
export type HouseholdListCommand = Command<HouseholdListInput>

const householdDefaultsInput = input({}, {}, 'filters')
export type HouseholdDefaultsInput = ReturnType<
  typeof householdDefaultsInput.read
>
export type HouseholdDefaultsCommand = Command<HouseholdDefaultsInput>

const householdShowsInput = input(
  { action: 'acao', show: 'serie', upTo: 'ate', now: 'agora' },
  { episodes: 'episodio' },
)
type HouseholdShowsInput = ReturnType<typeof householdShowsInput.read>
export type HouseholdShowsCommand = Command<HouseholdShowsInput>

const householdCreateInput = input({ name: 'nome' }, { members: 'pessoas' })
export type HouseholdCreateInput = ReturnType<typeof householdCreateInput.read>
export type HouseholdCreateCommand = Command<HouseholdCreateInput>

export const linkListInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  action: 'acao',
  film: 'filme',
  back: 'volta',
})
type LinkListInput = ReturnType<typeof linkListInput.read>
export type LinkListCommand = Command<LinkListInput>

const householdActionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdActionInput))
  .handler(async ({ data }) => {
    const { serveHouseholdAction } = await import('#/platform/households')
    return serveHouseholdAction(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdActionSubmit = submit(
  householdActionMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdActionInput.read(form),
  }),
)

const householdCollectionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdCollectionInput))
  .handler(async ({ data }) => {
    const { serveHouseholdCollection } = await import('#/platform/households')
    return serveHouseholdCollection(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdCollectionSubmit = submit(
  householdCollectionMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdCollectionInput.read(form),
  }),
)

const householdListMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdListInput))
  .handler(async ({ data }) => {
    const { serveHouseholdList } = await import('#/platform/lists')
    return serveHouseholdList(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdListSubmit = submit(
  householdListMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdListInput.read(form),
  }),
)

const householdDefaultsMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdDefaultsInput))
  .handler(async ({ data }) => {
    const { serveHouseholdDefaults } = await import('#/platform/households')
    return serveHouseholdDefaults(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdDefaultsSubmit = submit(
  householdDefaultsMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdDefaultsInput.read(form),
  }),
)

const householdShowsMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdShowsInput))
  .handler(async ({ data }) => {
    const { serveHouseholdShows } = await import('#/platform/lists')
    return serveHouseholdShows(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdShowsSubmit = submit(
  householdShowsMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdShowsInput.read(form),
  }),
)

const householdCreateMutation = createServerFn({ method: 'POST' })
  .validator(householdCreateInput.decode)
  .handler(async ({ data }) => {
    const { serveHouseholdCreate } = await import('#/platform/households')
    return serveHouseholdCreate({ ...requestContext(), data })
  })
export const householdCreateSubmit = submit(
  householdCreateMutation,
  householdCreateInput.read,
)

const linkListMutation = createServerFn({ method: 'POST' })
  .validator(linkListInput.decode)
  .handler(async ({ data }) => {
    const { serveLinkList } = await import('#/platform/lists')
    return serveLinkList({ ...requestContext(), data })
  })
export const linkListSubmit = submit(linkListMutation, linkListInput.read)

export type ListEdit = {
  id: string
  title: string
  description: string
  ranked: boolean
  visibility: 'public' | 'private'
  items: { film: string; note: string }[]
  query: string
}

function text(value: unknown) {
  if (typeof value !== 'string') throw new Error('Expected list text')
  return value.trim()
}

function listId(data: { id: string }) {
  return { id: text(data.id) }
}

export function listEdit(data: ListEdit): ListEdit {
  if (typeof data.ranked !== 'boolean' || !Array.isArray(data.items))
    throw new Error('Invalid list')
  if (data.visibility !== 'public' && data.visibility !== 'private')
    throw new Error('Invalid visibility')
  return {
    ...listId(data),
    title: text(data.title),
    description: text(data.description),
    ranked: data.ranked,
    visibility: data.visibility,
    items: data.items.map(({ film, note }) => ({
      film: text(film),
      note: text(note),
    })),
    query: text(data.query),
  }
}

export function editOf(
  id: string,
  items: ListEdit['items'],
  form: FormData,
): ListEdit {
  return {
    id,
    title: field(form, 'titulo') ?? '',
    description: field(form, 'descricao') ?? '',
    ranked: form.get('numerada') === 'sim',
    visibility: form.get('visibilidade') === 'publica' ? 'public' : 'private',
    items: items.map(({ film, note }) => ({ film, note })),
    query: searchAsked(form, 'buscar') ? (field(form, 'buscar') ?? '') : '',
  }
}

export const cloneList = createServerFn({ method: 'POST' })
  .validator(listId)
  .handler(async ({ data }) => {
    const { serveClone } = await import('#/platform/lists')
    return serveClone({ ...requestContext(), data })
  })

export const createList = createServerFn({ method: 'POST' })
  .validator((data: { title: string }) => ({ title: text(data.title) }))
  .handler(async ({ data }) => {
    const { serveCreate } = await import('#/platform/lists')
    return serveCreate({ ...requestContext(), data })
  })

export const removeList = createServerFn({ method: 'POST' })
  .validator(listId)
  .handler(async ({ data }) => {
    const { serveRemove } = await import('#/platform/lists')
    return serveRemove({ ...requestContext(), data })
  })

export const saveList = createServerFn({ method: 'POST' })
  .validator(listEdit)
  .handler(async ({ data }) => {
    const { serveSave } = await import('#/platform/lists')
    return serveSave({ ...requestContext(), data })
  })

export const historyInput = input({
  action: 'acao',
  origin: 'origem',
  id: 'id',
  day: 'dia',
  unknownDay: 'nao-lembro',
  rating: 'nota',
  thought: 'achou',
  rewatch: 'revisto',
  spoiler: 'spoiler',
  onlyMe: 'so-eu',
})
export type HistoryInput = ReturnType<typeof historyInput.read>
export type HistoryCommand = Command<HistoryInput>

export const moderationActionInput = input({
  action: 'acao',
  target: 'alvo',
  report: 'denuncia',
  reason: 'motivo',
  profile: 'perfil',
  text: 'texto',
  back: 'voltar',
})
export type ModerationActionInput = ReturnType<
  typeof moderationActionInput.read
>
export type ModerationActionCommand = Command<ModerationActionInput>

const profileSwitchInput = input({ publicProfile: 'publico' })
type ProfileSwitchInput = ReturnType<typeof profileSwitchInput.read>
export type ProfileSwitchCommand = Command<ProfileSwitchInput>

const showHistoryInput = input({ show: 'mostrar' })
type ShowHistoryInput = ReturnType<typeof showHistoryInput.read>
export type ShowHistoryCommand = Command<ShowHistoryInput>

export const reactionsInput = input({
  action: 'acao',
  target: 'alvo',
  id: 'id',
  text: 'texto',
  back: 'voltar',
})
export type ReactionsInput = ReturnType<typeof reactionsInput.read>
export type ReactionsCommand = Command<ReactionsInput>

const followInput = input({ action: 'acao' })
type FollowInput = ReturnType<typeof followInput.read>
export type FollowCommand = Command<FollowInput>

const historyMutation = createServerFn({ method: 'POST' })
  .validator(historyInput.decode)
  .handler(async ({ data }) => {
    const { serveHistory } = await import('#/platform/lists')
    return serveHistory({ ...requestContext(), data })
  })
export const historySubmit = submit(historyMutation, historyInput.read)

const moderationActionMutation = createServerFn({ method: 'POST' })
  .validator(moderationActionInput.decode)
  .handler(async ({ data }) => {
    const { serveModerationAction } = await import('#/platform/lists')
    return serveModerationAction({ ...requestContext(), data })
  })
export const moderationActionSubmit = submit(
  moderationActionMutation,
  moderationActionInput.read,
)

const profileSwitchMutation = createServerFn({ method: 'POST' })
  .validator(profileSwitchInput.decode)
  .handler(async ({ data }) => {
    const { serveProfileSwitch } = await import('#/platform/lists')
    return serveProfileSwitch({ ...requestContext(), data })
  })
export const profileSwitchSubmit = submit(
  profileSwitchMutation,
  profileSwitchInput.read,
)

const showHistoryMutation = createServerFn({ method: 'POST' })
  .validator(showHistoryInput.decode)
  .handler(async ({ data }) => {
    const { serveShowHistory } = await import('#/platform/lists')
    return serveShowHistory({ ...requestContext(), data })
  })
export const showHistorySubmit = submit(
  showHistoryMutation,
  showHistoryInput.read,
)

const reactionsMutation = createServerFn({ method: 'POST' })
  .validator(reactionsInput.decode)
  .handler(async ({ data }) => {
    const { serveReactions } = await import('#/platform/lists')
    return serveReactions({ ...requestContext(), data })
  })
export const reactionsSubmit = submit(reactionsMutation, reactionsInput.read)

const followMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: { handle: string; input: ReturnType<typeof followInput.read> }) => ({
      handle: data.handle,
      input: followInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveFollow } = await import('#/platform/lists')
    return serveFollow(
      { ...requestContext(), data: data.input },
      parameter(data.handle),
    )
  })
export const followSubmit = submit(followMutation, (form, url) => ({
  handle: segment(url, 2),
  input: followInput.read(form),
}))

const tvInput = input({
  household: 'casa',
  code: 'codigo',
  device: 'tv',
  target: 'receptor',
})
export type TvCommand = Command<ReturnType<typeof tvInput.read>>
const tvMutation = createServerFn({ method: 'POST' })
  .validator(tvInput.decode)
  .handler(async ({ data }) => {
    const { serveTvAction } = await import('#/platform/households')
    return serveTvAction({ ...requestContext(), data })
  })
export const tvSubmit = submit(tvMutation, tvInput.read)
