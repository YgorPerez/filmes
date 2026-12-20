import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { filmPage, type Engine } from '@filmes/engine'
import {
  filmVersion,
  listVersion,
  type Edit,
  type Answer,
} from '@filmes/finder/edits'
import { listEdit } from '#/content/lists'
import { listEditor, applyListEdit } from './lists'
import { makeUnseenSends } from './unsee'
import { applyFilmAction } from './film-page'
import { peopleFromEngine } from './people'
import { serverEnv } from './server-env'
import type { Owner } from './owners'
import { identity, authorize, isResult } from './form-post'
import { appEngine } from './engine'

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex')
export async function webEdit(http: Request, edit: Edit) {
  const { owner, origin } = await identity(http)
  if (isResult(authorize(http, owner, origin)) || !owner)
    return { locked: true }
  return applyEdit(edit, owner, appEngine())
}

// Serialize version checks with writes from both transports in the app process.
const writing = new Map<string, Promise<Answer>>()

// The caller has authenticated the cookie and origin or the phone's finder grant.
export async function applyEdit(
  edit: Edit,
  owner: Owner,
  engine: Engine,
  path = serverEnv().AUTH_DATABASE_PATH + '.edits',
): Promise<Answer> {
  if (
    !edit ||
    edit.person !== owner.person ||
    typeof edit.id !== 'string' ||
    !/^([a-f0-9-]{36})$/.test(edit.id)
  )
    return { locked: true }
  const previous = writing.get(owner.person)
  const run = () => commit(edit, owner, engine, path)
  const result = previous ? previous.then(run, run) : run()
  writing.set(owner.person, result)
  try {
    return await result
  } finally {
    if (writing.get(owner.person) === result) writing.delete(owner.person)
  }
}
async function commit(
  edit: Edit,
  owner: Owner,
  engine: Engine,
  path: string,
): Promise<Answer> {
  const db = new DatabaseSync(path)
  try {
    db.exec(
      'CREATE TABLE IF NOT EXISTS receipts (reader TEXT PRIMARY KEY, payload TEXT, destination TEXT)',
    )
    const key = digest(JSON.stringify([owner.person, owner.email, edit.id]))
    if (
      !('film' in edit) &&
      (!edit.list ||
        typeof edit.list.id !== 'string' ||
        !Array.isArray(edit.list.items))
    )
      return { pending: true }
    const payload = digest(
      JSON.stringify('film' in edit ? [edit.film, edit.input] : edit.list),
    )
    const old = db
      .prepare('SELECT payload,destination FROM receipts WHERE reader=?')
      .get(key)
    if (old)
      return old.payload === payload && typeof old.destination === 'string'
        ? { to: old.destination }
        : { pending: true }
    let write
    if ('film' in edit) {
      if (
        typeof edit.film !== 'string' ||
        !/^tt\d+$/.test(edit.film) ||
        !edit.input ||
        Object.values(edit.input).some(
          (v) => v !== undefined && typeof v !== 'string',
        ) ||
        ![
          'nota',
          'registrar',
          'vez',
          'nao-vi',
          'quero-ver',
          'tirar-da-lista',
        ].includes(edit.input.action ?? '')
      )
        return { pending: true }
      const current = await engine.run(
        filmPage({ id: edit.film, viewer: owner.person }),
        { owner: owner.person },
      )
      if (current.exitCode !== 0 || !current.output.viewer)
        return { pending: true }
      const viewer = current.output.viewer
      const version = filmVersion(viewer)
      if (version !== edit.version && digest(version) !== edit.version)
        return { conflict: digest(version) }
      const data = {
        ...edit.input,
        replaces: viewer.rating?.id,
        id: viewer.rating?.id,
      }
      write = () =>
        applyFilmAction(
          data,
          edit.film,
          owner,
          peopleFromEngine(engine),
          makeUnseenSends(engine),
        )
    } else {
      const list = await listEditor(engine, owner, edit.list.id)
      if (!list || list === 'unknown') return { pending: true }
      const version = listVersion(list)
      if (version !== edit.version && digest(version) !== edit.version)
        return { conflict: digest(version) }
      const data = listEdit({
        ...edit.list,
        query: edit.list.query ?? '',
        description: edit.list.description ?? '',
        items: edit.list.items.map(({ film, note }) => ({
          film,
          note: note ?? '',
        })),
      })
      write = () => applyListEdit(data, owner, engine)
    }
    if (
      !db
        .prepare('INSERT OR IGNORE INTO receipts VALUES (?,?,NULL)')
        .run(key, payload).changes
    )
      return { pending: true }
    // Committing the claim first also prevents a second watch after process death.
    const result = await write()
    if (!result.to || result.to.includes('?erro='))
      db.prepare('DELETE FROM receipts WHERE reader=?').run(key)
    else
      db.prepare('UPDATE receipts SET destination=? WHERE reader=?').run(
        result.to,
        key,
      )
    return { to: result.to }
  } finally {
    db.close()
  }
}
