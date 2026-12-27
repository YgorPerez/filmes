import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import type { TvDevice } from '@filmes/engine'
import { authDatabasePath } from './auth-database-path'

type Scope = {
  household: string
  person: string
  name: string
  devices: TvDevice[]
  receiver?: string
}
type Title = {
  film: string
  title: string
  item?: {
    episode: string
    season: number | null
    number: number | null
    code: string | null
    title: string
  }
  /** The ids the Episódio had before its IMDb one (#4083). */
  former?: readonly string[]
}
const reply = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'cache-control': 'private, no-store' },
  })
const refused = () => reply({}, 403)

export function downloadExchange(
  scope: Scope,
  body: Record<string, unknown>,
  titles: Title[],
) {
  const db = new DatabaseSync(authDatabasePath() + '.downloads')
  try {
    db.exec(`PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS phones (household TEXT, device TEXT, PRIMARY KEY(household,device));
 CREATE TABLE IF NOT EXISTS requests (household TEXT, device TEXT, person TEXT, title TEXT, operation TEXT UNIQUE, payload TEXT, status TEXT, PRIMARY KEY(household,device,person,title));
 BEGIN IMMEDIATE`)
    const result =
      body.inbox === true
        ? inbox(db, scope, body)
        : send(db, scope, body, titles)
    db.exec(result.ok ? 'COMMIT' : 'ROLLBACK')
    return result
  } finally {
    db.close()
  }
}

function inbox(
  db: DatabaseSync,
  { household, person, devices, receiver }: Scope,
  body: Record<string, unknown>,
) {
  if (!receiver || !devices.some((d) => d.id === receiver && !d.target))
    return refused()
  db.prepare('INSERT OR IGNORE INTO phones VALUES(?,?)').run(
    household,
    receiver,
  )
  const scope = [household, receiver, person]
  if (body.operation !== undefined) {
    const { operation, status } = body
    if (
      typeof operation !== 'string' ||
      typeof status !== 'string' ||
      !/^(received|ready|failed|queued|wifi|offline|removed|[0-9]{1,3}%)$/.test(
        status,
      )
    )
      return refused()
    const update =
      db.prepare(`UPDATE requests SET status=? WHERE household=? AND device=? AND person=? AND operation=?
 AND (status='requested' AND ?='received' OR status NOT IN ('requested','removed') AND (?!='received' OR status='received'))`)
    if (!update.run(status, ...scope, operation, status, status).changes)
      return refused()
  }
  const items = db
    .prepare(
      "SELECT operation,payload,status FROM requests WHERE household=? AND device=? AND person=? AND status!='removed'",
    )
    .all(...scope)
    .map(({ operation, payload, status }) => ({
      operation,
      status,
      ...(JSON.parse(String(payload)) as object),
    }))
  return reply({ items })
}

function registeredPhones(
  db: DatabaseSync,
  household: string,
  devices: TvDevice[],
  receiver?: string,
) {
  const registered = db
    .prepare('SELECT device FROM phones WHERE household=?')
    .all(household)
  return devices
    .filter(
      (d) =>
        !d.target &&
        d.id !== receiver &&
        registered.some((row) => row.device === d.id),
    )
    .map((d) => ({
      id: d.id,
      name: (d.name || 'Celular') + ' · ' + d.id.slice(-4).toUpperCase(),
    }))
}

/** The id of `ids` (JSON) a request to the phone already went under. */
function sentAs(db: DatabaseSync, asked: string[], ids: string) {
  const sent = db
    .prepare(
      'SELECT title FROM requests WHERE household=? AND device=? AND person=? AND title IN (SELECT value FROM json_each(?))',
    )
    .get(...asked, ids)
  return sent && String(sent.title)
}

function send(
  db: DatabaseSync,
  { household, person, name, devices, receiver }: Scope,
  body: Record<string, unknown>,
  titles: Title[],
) {
  const phones = registeredPhones(db, household, devices, receiver)
  const { destination } = body
  if (
    destination !== undefined &&
    (typeof destination !== 'string' ||
      !phones.some((d) => d.id === destination))
  )
    return refused()
  const items = titles.map(({ film, title, item, former = [] }) => {
    const id = item?.episode ?? film
    // A phone keeps the id it was sent, in the file too: the request goes on
    // under it.
    const ids = JSON.stringify([id, ...former])
    const payload = {
      id,
      title: item
        ? [title, item.code, item.title].filter(Boolean).join(' · ')
        : title,
      ...(item && { show: film, season: item.season, number: item.number }),
    }
    if (typeof destination === 'string') {
      const asked = [household, destination, person]
      const args = [...asked, sentAs(db, asked, ids) ?? id]
      db.prepare(
        "INSERT OR IGNORE INTO requests VALUES(?,?,?,?,?,?,'requested')",
      ).run(...args, randomUUID(), JSON.stringify(payload))
      if (
        Array.isArray(body.retry) &&
        body.retry.every((id) => typeof id === 'string')
      )
        db.prepare(
          "UPDATE requests SET operation=?,status='requested' WHERE household=? AND device=? AND person=? AND title=? AND status='removed' AND operation IN (SELECT value FROM json_each(?))",
        ).run(randomUUID(), ...args, JSON.stringify(body.retry))
    }
    const reports = db
      .prepare(
        "SELECT device,status,CASE WHEN status='removed' THEN operation END AS retry FROM requests WHERE household=? AND person=? AND title IN (SELECT value FROM json_each(?))",
      )
      .all(household, person, ids)
    return {
      ...payload,
      reports: reports
        .filter((row) => phones.some((d) => d.id === row.device))
        .map(({ device, status, retry }) => ({
          device,
          status,
          ...(retry && { operation: retry }),
        })),
    }
  })
  return reply({ name, phones, items })
}
