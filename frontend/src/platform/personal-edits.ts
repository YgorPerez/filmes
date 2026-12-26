import { starsLabel } from '@filmes/finder/stars'
import { mergeLists } from './list-merge'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import {
  editReceipt,
  saveEditReceipt,
  filmPage,
  type FilmPageViewer,
  type Engine,
} from '@filmes/engine'
import {
  personalAction,
  filmVersion,
  listVersion,
  listSummary,
  type Edit,
  type Answer,
} from '@filmes/finder/edits'
import { listEdit } from '#/content/lists'
import {
  listEditor,
  applyListEdit,
  deletePersonalList,
  runListCreate,
} from './lists'
import { makeUnseenSends } from './unsee'
import { applyFilmAction } from './film-page'
import {
  undoGalleryMark,
  mark,
  toggle,
  posterMark,
  peopleFromEngine,
} from './people'
import { listEditorPath, MY_LISTS } from '#/content/session-request'
import { parseFilmAction } from '#/content/person-action'
import { parseSeen } from '#/content/gallery-search'
import type { Owner } from './owners'
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex')
// Serialize version checks with writes from both transports in the app process.
const writing = new Map<string, Promise<Answer>>()

// The caller has authenticated the cookie and origin or the phone's finder grant.
export async function applyEdit(
  edit: Edit,
  caller: Caller & { path: string },
): Promise<Answer> {
  const { owner, path } = caller
  if (
    !edit ||
    edit.person !== owner.person ||
    typeof edit.id !== 'string' ||
    !/^([a-f0-9-]{36})$/.test(edit.id)
  )
    return { locked: true }
  const previous = writing.get(path)
  const run = () => commit(edit, caller)
  const result = previous ? previous.then(run, run) : run()
  writing.set(path, result)
  try {
    return await result
  } finally {
    if (writing.get(path) === result) writing.delete(path)
  }
}
async function commit(
  edit: Edit,
  caller: Caller & { path: string },
): Promise<Answer> {
  // This database holds no data. SQLite releases the process lock on exit.
  const lock = new DatabaseSync(caller.path)
  try {
    lock.exec('BEGIN IMMEDIATE')
    return await receipt(edit, caller)
  } finally {
    lock.close()
  }
}

type Caller = { owner: Owner; engine: Engine }
type FilmEdit = Extract<Edit, { film: string }>
type ListEdit = Extract<Edit, { list: unknown }>
async function receipt(edit: Edit, caller: Caller): Promise<Answer> {
  const { owner, engine } = caller
  const identity = {
    person: owner.person,
    email: owner.email,
    operation: edit.id,
  }
  const key = digest(JSON.stringify([owner.person, owner.email, edit.id]))
  const payload = digest(
    JSON.stringify(
      'film' in edit ? [edit.film, edit.input] : [edit.operation, edit.list],
    ),
  )
  const old = await engine.run(editReceipt(identity))
  if (old.exitCode !== 0) return { pending: true }
  if (old.output)
    return old.output.payload === payload
      ? (JSON.parse(old.output.destination) as Answer)
      : { pending: true }
  const result =
    'film' in edit
      ? await filmChange(edit, caller)
      : await listChange(edit, caller, key)
  return remember(engine, identity, payload, result)
}
async function remember(
  engine: Engine,
  identity: Parameters<typeof editReceipt>[0],
  payload: string,
  result: Answer,
): Promise<Answer> {
  if (result.to && !result.to.includes('?erro=')) {
    const saved = await engine.run(
      saveEditReceipt(identity, {
        payload,
        destination: JSON.stringify(result),
      }),
    )
    // Opened by someone else, a Pessoa without a Conta has nowhere to keep it. The checks of what changed already make
    // the same edit sent again harmless.
    if (saved.exitCode !== 0 || (!saved.output && identity.email))
      return { pending: true }
  }
  return result
}
function matches(edit: Edit, current: string) {
  return edit.version === current || edit.version === digest(current)
}
async function create(
  edit: ListEdit,
  { engine, owner }: Caller,
  key: string,
): Promise<Answer> {
  const done = await runListCreate(engine, owner, edit.list.title, {
    // A Lista restored over a deletion is saved whole right after.
    films:
      edit.operation === 'create' ? edit.list.items.map((i) => i.film) : [],
    operationKey: key,
  })
  return done.exitCode === 0
    ? created(done.output.id)
    : { to: MY_LISTS + '?erro=falha' }
}
function created(listId: string) {
  return { listId, to: listEditorPath(listId) + '?feito=criada' }
}
async function listChange(
  edit: ListEdit,
  caller: Caller,
  key: string,
): Promise<Answer> {
  const { list, operation } = edit
  if (
    !list ||
    typeof list.id !== 'string' ||
    typeof list.title !== 'string' ||
    !Array.isArray(list.items)
  )
    return { pending: true }
  if (operation === 'create') return create(edit, caller, key)
  return updateList(edit, caller, key)
}
async function updateList(
  edit: ListEdit,
  caller: Caller,
  key: string,
): Promise<Answer> {
  const { operation, list } = edit
  const { engine, owner } = caller
  const current = await listEditor(engine, owner, list.id)
  if (current === 'unknown' && operation === 'delete')
    return { to: MY_LISTS + '?feito=excluida' }
  if (!current) return { pending: true }
  if (current === 'unknown') {
    const conflict = digest('missing:' + list.id)
    if (edit.version !== conflict)
      return {
        conflict,
        current: 'Lista excluída. Sua versão cria uma nova Lista.',
      }
    const restored = await create(edit, caller, key)
    if (!restored.listId) return restored
    const saved = await saveList({ ...list, id: restored.listId }, caller)
    return { ...saved, listId: restored.listId }
  }
  return changeExisting(edit, caller, current)
}
function changeExisting(
  edit: ListEdit,
  { engine, owner }: Caller,
  current: Parameters<typeof listVersion>[0],
) {
  const { operation, list } = edit
  const version = listVersion(current)
  if (
    operation !== 'delete' &&
    listVersion({
      ...current,
      ...list,
      items: list.items.map((item) => ({
        ...item,
        title: '',
        year: null,
        note: item.note || null,
      })),
      description: list.description || null,
    }) === version
  )
    return { to: listEditorPath(list.id) + '?feito=salva' }
  if (!matches(edit, version)) {
    const merged =
      operation !== 'delete' && mergeLists(edit.version, list, current)
    if (merged) return saveList(merged, { engine, owner })
    return { conflict: digest(version), current: listSummary(current) }
  }
  if (operation === 'delete') return deletePersonalList(engine, owner, list.id)
  return saveList(list, { engine, owner })
}
function saveList(list: ListEdit['list'], { engine, owner }: Caller) {
  const data = listEdit({
    ...list,
    description: list.description ?? '',
    items: list.items.map(({ film, note }) => ({ film, note: note ?? '' })),
  })
  return applyListEdit(data, owner, engine)
}
function watchApplied(input: FilmEdit['input'], viewer: FilmPageViewer) {
  if (input.action === 'vez') return sameWatch(input, viewer)
  return (
    !!viewer.seen &&
    ![
      input.thought,
      input.day,
      input.rewatch,
      input.onlyMe,
      input.unknownDay,
    ].some(Boolean)
  )
}
function sameWatch(input: FilmEdit['input'], viewer: FilmPageViewer) {
  const watch = viewer.rating?.watch ?? null
  const action = parseFilmAction({ ...input, id: viewer.rating?.id })
  if (!watch || action?.kind !== 'watch') return false
  const { watched, text, spoiler, private: onlyMe, rewatch } = action
  return (
    JSON.stringify([watched, text, spoiler, onlyMe, rewatch]) ===
    JSON.stringify([
      watch.watched,
      watch.text,
      watch.spoiler,
      watch.private,
      watch.rewatch,
    ])
  )
}
function applied(edit: FilmEdit, viewer: FilmPageViewer) {
  switch (edit.input.action) {
    case 'nota':
      return viewer.rating?.value === Number(edit.input.rating)
    case 'vez':
    case 'registrar':
      return watchApplied(edit.input, viewer)
    case 'nao-vi':
      return !viewer.rating && !viewer.seen
    case 'quero-ver':
      return !!viewer.watchlist
    case 'tirar-da-lista':
      return !viewer.watchlist
    default:
      return false
  }
}
function details(watch: NonNullable<FilmPageViewer['rating']>['watch']) {
  if (!watch) return []
  return [
    watch.watched ?? 'Não lembro quando',
    watch.text,
    watch.rewatch && 'Revi',
    watch.private && 'Só eu',
    watch.spoiler && 'Spoiler',
  ]
}
function describe(viewer: FilmPageViewer) {
  const watch = viewer.rating?.watch ?? null
  const rating = viewer.rating
    ? starsLabel(viewer.rating.value)
    : viewer.seen
      ? 'Já vi'
      : 'Não vi'
  return [
    rating,
    ...details(watch),
    viewer.watchlist ? 'Quero ver' : 'Fora da lista',
  ]
    .filter(Boolean)
    .join(' · ')
}
async function filmChange(edit: FilmEdit, caller: Caller): Promise<Answer> {
  const { film, input } = edit
  if (
    typeof film !== 'string' ||
    !/^tt\d+$/.test(film) ||
    !input ||
    Object.values(input).some((v) => v !== undefined && typeof v !== 'string')
  )
    return { pending: true }
  if (input.gallery) return galleryChange(edit, caller)
  return filmPageChange(edit, caller)
}
async function filmPageChange(
  edit: FilmEdit,
  { engine, owner }: Caller,
): Promise<Answer> {
  const { film, input } = edit
  if (!personalAction(input)) return { pending: true }
  const page = await engine.run(filmPage({ id: film, viewer: owner.person }), {
    owner: owner.person,
  })
  if (page.exitCode !== 0 || !page.output.viewer) return { pending: true }
  const viewer = page.output.viewer
  return writeFilm(edit, { engine, owner }, viewer)
}
function writeFilm(
  edit: FilmEdit,
  { engine, owner }: Caller,
  viewer: FilmPageViewer,
) {
  const { film, input } = edit
  if (applied(edit, viewer)) return { to: '/filme/' + film + '?feito=igual' }
  const version = filmVersion(viewer)
  if (!matches(edit, version))
    return { conflict: digest(version), current: describe(viewer) }
  const data = { ...input, replaces: viewer.rating?.id, id: viewer.rating?.id }
  return applyFilmAction(
    data,
    film,
    owner,
    peopleFromEngine(engine),
    makeUnseenSends(engine),
  )
}
async function galleryChange(
  edit: FilmEdit,
  { engine, owner }: Caller,
): Promise<Answer> {
  const { film, input } = edit
  const state = await posterMark(engine, owner.person, film)
  if (!state) return { pending: true }
  const by = {
    person: owner.person,
    author: { name: owner.name, email: owner.email },
  }
  if (
    input.gallery === 'list' &&
    (input.action === 'quero-ver' || input.action === 'tirar-da-lista')
  )
    return galleryList(edit, engine, by, state.watchlist ?? null)
  if (input.gallery !== 'seen') return { pending: true }
  return gallerySeen(edit, engine, by, state.seen ?? null)
}
type Author = Parameters<typeof mark>[1]
async function galleryList(
  edit: FilmEdit,
  engine: Engine,
  by: Author,
  watchlist: string | null,
): Promise<Answer> {
  const { film, input } = edit
  const to = '/filme/' + film
  const on = input.action === 'quero-ver'
  if ((watchlist === 'filmes') === on) return { to, gallery: { watchlist } }
  const version = JSON.stringify(watchlist)
  if (!matches(edit, version))
    return {
      conflict: digest(version),
      current:
        watchlist === 'filmes' ? 'Finder' : (watchlist ?? 'Fora da lista'),
    }
  return galleryAnswer(to, await toggle(engine, by, { film, on }))
}
function galleryAnswer(
  to: string,
  result: Awaited<ReturnType<typeof mark | typeof toggle>>,
): Answer {
  return result.exitCode === 0
    ? { to, gallery: result.output }
    : { pending: true }
}
async function gallerySeen(
  edit: FilmEdit,
  engine: Engine,
  by: Author,
  seen: number | 'seen' | null,
): Promise<Answer> {
  const { film, input } = edit
  const to = '/filme/' + film
  if (input.action === 'desfazer')
    return undoSeen(edit, engine, by, seen, input.undo)
  const asked = parseSeen({ film, rating: input.rating, undo: [] })
  if (asked?.kind !== 'mark') return { pending: true }

  if (sameMark(asked.said, seen))
    return { to, gallery: { mark: seen, undo: [] } }
  const version = JSON.stringify(seen)
  if (!matches(edit, version))
    return {
      conflict: digest(version),
      current: stamp(seen),
    }
  return galleryAnswer(to, await mark(engine, by, asked))
}
function sameMark(
  said: Parameters<typeof mark>[2]['said'],
  seen: number | 'seen' | null,
) {
  return seen === said || (said === 'seen' && seen !== null)
}
function stamp(seen: number | 'seen' | null) {
  return typeof seen === 'number' ? starsLabel(seen) : seen ? 'Já vi' : 'Não vi'
}

async function undoSeen(
  edit: FilmEdit,
  engine: Engine,
  by: Author,
  seen: number | 'seen' | null,
  tokens: string,
): Promise<Answer> {
  const { film } = edit
  const to = '/filme/' + film

  const request = parseSeen({
    film,
    rating: undefined,
    undo: tokens?.split(',') ?? [],
  })
  if (request?.kind !== 'undo') return { pending: true }
  const version = JSON.stringify(seen)
  if (!matches(edit, version))
    return { conflict: digest(version), current: stamp(seen) }
  return galleryAnswer(to, await undoGalleryMark(engine, by, request.tokens))
}
