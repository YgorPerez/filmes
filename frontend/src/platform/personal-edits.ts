import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { filmPage, type FilmPageViewer, type Engine } from '@filmes/engine'
import {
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
  myLists,
} from './lists'
import { makeUnseenSends } from './unsee'
import { applyFilmAction } from './film-page'
import { mark, toggle, posterMark, peopleFromEngine } from './people'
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
  owner: Owner,
  engine: Engine,
  path: string,
): Promise<Answer> {
  if (
    !edit ||
    edit.person !== owner.person ||
    typeof edit.id !== 'string' ||
    !/^([a-f0-9-]{36})$/.test(edit.id)
  )
    return { locked: true }
  const previous = writing.get(path)
  const run = () => commit(edit, owner, engine, path)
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
  owner: Owner,
  engine: Engine,
  path: string,
): Promise<Answer> {
  // A transaction on a separate lock file releases automatically on process
  // death. Persist the intent before touching the engine, then reconcile a
  // missing receipt against the current state on the next explicit request.
  const lock = new DatabaseSync(path + '.lock')
  try {
    lock.exec('BEGIN IMMEDIATE')
    const db = new DatabaseSync(path)
    try {
      return await receipt(db, edit, { owner, engine })
    } finally {
      db.close()
    }
  } finally {
    lock.close()
  }
}

type Caller = { owner: Owner; engine: Engine }
type FilmEdit = Extract<Edit, { film: string }>
type ListEdit = Extract<Edit, { list: unknown }>
async function receipt(
  db: DatabaseSync,
  edit: Edit,
  caller: Caller,
): Promise<Answer> {
  db.exec(
    'CREATE TABLE IF NOT EXISTS receipts (reader TEXT PRIMARY KEY, payload TEXT, destination TEXT)',
  )
  const { owner } = caller
  const key = digest(JSON.stringify([owner.person, owner.email, edit.id]))
  const payload = digest(
    JSON.stringify(
      'film' in edit ? [edit.film, edit.input] : [edit.operation, edit.list],
    ),
  )
  const old = db
    .prepare('SELECT payload,destination FROM receipts WHERE reader=?')
    .get(key)
  const done = completed(old, payload)
  if (done) return done
  const save = (value: string) =>
    db
      .prepare('INSERT OR REPLACE INTO receipts VALUES (?,?,?)')
      .run(key, payload, value)
  const result =
    'film' in edit
      ? await filmChange(edit, caller)
      : await listChange(edit, caller, old?.destination, save)
  if (result.to?.includes('?erro='))
    db.prepare('DELETE FROM receipts WHERE reader=?').run(key)
  else if (result.to) save(JSON.stringify(result))
  return result
}
function completed(
  old: Record<string, unknown> | undefined,
  payload: string,
): Answer | undefined {
  if (!old) return
  if (old.payload !== payload) return { pending: true }
  const value = old.destination
  if (typeof value !== 'string') return
  if (value.startsWith('/')) return { to: value }
  if (value.startsWith('{')) return JSON.parse(value) as Answer
}
function matches(edit: Edit, current: string) {
  return edit.version === current || edit.version === digest(current)
}
async function create(
  edit: ListEdit,
  { engine, owner }: Caller,
  before: unknown,
  save: (value: string) => void,
): Promise<Answer> {
  const lists = await myLists(engine, owner)
  if (!lists) return { pending: true }
  const title = edit.list.title.trim()
  const previous =
    typeof before === 'string' ? new Set(JSON.parse(before) as string[]) : null
  const recovered =
    previous &&
    lists.find((list) => !previous.has(list.id) && list.title === title)
  if (!previous) save(JSON.stringify(lists.map((list) => list.id)))
  if (recovered) return created(recovered.id)
  const done = await runListCreate(engine, owner, title)
  return done.exitCode === 0
    ? created(done.output.id)
    : { to: MY_LISTS + '?erro=pedido' }
}
function created(listId: string) {
  return { listId, to: listEditorPath(listId) + '?feito=criada' }
}
async function listChange(
  edit: ListEdit,
  caller: Caller,
  before: unknown,
  save: (value: string) => void,
): Promise<Answer> {
  const { list, operation } = edit
  if (
    !list ||
    typeof list.id !== 'string' ||
    typeof list.title !== 'string' ||
    !Array.isArray(list.items)
  )
    return { pending: true }
  if (operation === 'create') return create(edit, caller, before, save)
  return updateList(edit, caller)
}
async function updateList(edit: ListEdit, caller: Caller): Promise<Answer> {
  const { operation, list } = edit
  const { engine, owner } = caller
  const current = await listEditor(engine, owner, list.id)
  if (current === 'unknown' && operation === 'delete')
    return { to: MY_LISTS + '?feito=excluida' }
  if (!current || current === 'unknown') return { pending: true }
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
  if (!matches(edit, version))
    return { conflict: digest(version), current: listSummary(current) }
  if (operation === 'delete') return deletePersonalList(engine, owner, list.id)
  const data = listEdit({
    ...list,
    query: list.query ?? '',
    description: list.description ?? '',
    items: list.items.map(({ film, note }) => ({ film, note: note ?? '' })),
  })
  return applyListEdit(data, owner, engine)
}
const actions = new Set([
  'nota',
  'registrar',
  'vez',
  'nao-vi',
  'quero-ver',
  'tirar-da-lista',
])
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
    ? 'Nota ' + viewer.rating.value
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
  if (!actions.has(input.action ?? '')) return { pending: true }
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
  if (input.gallery === 'list')
    return galleryList(edit, engine, by, state.watchlist ?? null)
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
    return { conflict: digest(version), current: watchlist ?? 'Fora da lista' }
  return galleryAnswer(to, await toggle(engine, by, { film, on }))
}
function galleryAnswer(
  to: string,
  result: Awaited<ReturnType<typeof mark | typeof toggle>>,
): Answer {
  return result.exitCode === 0 && !('error' in result.output)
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
  return typeof seen === 'number' ? 'Nota ' + seen : seen ? 'Já vi' : 'Não vi'
}
