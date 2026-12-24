import type { Edit } from '@filmes/finder/edits'

type List = Extract<Edit, { list: unknown }>['list']
type Items = List['items']
const collision = Symbol('collision')
function choose<T>(base: T, local: T, remote: T) {
  if (local === base || local === remote) return remote
  return remote === base ? local : collision
}
const notes = (items: Items) =>
  new Map(items.map(({ film, note }) => [film, note || null]))

// Compare only common films when deciding which side moved them. Additions
// keep their neighbours on each side, server first in a shared gap.
function order(base: string[], local: string[], remote: string[]) {
  const localIds = new Set(local)
  const remoteIds = new Set(remote)
  const common = new Set(
    base.filter((id) => localIds.has(id) && remoteIds.has(id)),
  )
  const project = (ids: string[]) =>
    ids.filter((id) => common.has(id)).join(',')
  const selected = choose(project(base), project(local), project(remote))
  if (selected === collision) return null
  return selected === project(remote)
    ? insert(remote, local, common)
    : insert(local, remote, common)
}

function insert(first: string[], second: string[], common: Set<string>) {
  const known = new Set(first)
  const shared = new Set(second.filter((id) => known.has(id)))
  if (
    shared.size > common.size &&
    first.filter((id) => shared.has(id)).join(',') !== [...shared].join(',')
  )
    return null
  const before = new Map<string, string[]>()
  let pending: string[] = []
  for (const film of second) {
    if (!known.has(film)) pending.push(film)
    else if (pending.length) {
      before.set(film, pending)
      pending = []
    }
  }
  return [...first.flatMap((id) => [...(before.get(id) ?? []), id]), ...pending]
}
// A deleted film may still have moved across another original film.
function movedDeletion(
  base: string[],
  side: Items,
  other: Map<string, string | null>,
) {
  const rank = new Map(base.map((id, i) => [id, i]))
  // An inversion matters if either endpoint was deleted on the other side.
  let highest = -1
  let highestDeleted = -1
  for (const { film } of side) {
    const index = rank.get(film)
    if (index === undefined) continue
    if (index < highestDeleted) return true
    if (!other.has(film)) {
      if (index < highest) return true
      highestDeleted = index
    }
    highest = Math.max(index, highest)
  }
  return false
}

function mergedItems(
  base: Map<string, string | null>,
  local: Items,
  remote: Items,
) {
  const mine = notes(local),
    theirs = notes(remote)
  if (
    movedDeletion([...base.keys()], local, theirs) ||
    movedDeletion([...base.keys()], remote, mine)
  )
    return null
  const kept = new Map<string, string | null>()
  for (const film of new Set([...mine.keys(), ...theirs.keys()])) {
    const note = choose(base.get(film), mine.get(film), theirs.get(film))
    if (note === collision) return null
    if (note !== undefined) kept.set(film, note)
  }
  const remaining = (items: typeof base) =>
    [...items.keys()].filter((id) => kept.has(id))
  const ids = order(remaining(base), remaining(mine), remaining(theirs))
  return ids?.map((film) => ({ film, note: kept.get(film)! }))
}

function validRow(row: unknown): row is [string, string | null] {
  return (
    Array.isArray(row) &&
    typeof row[0] === 'string' &&
    (typeof row[1] === 'string' || row[1] === null)
  )
}

// A digest from an earlier conflict is not a base snapshot. If the list
// changed again, the author must see the newer version before replacing it.
export function mergeLists(version: string, local: List, remote: List) {
  let snapshot: unknown
  try {
    snapshot = JSON.parse(version)
  } catch {
    return null
  }
  if (!Array.isArray(snapshot) || snapshot.length !== 6) return null
  const [title, description, visibility, ranked, , rows] = snapshot
  if (!Array.isArray(rows) || !rows.every(validRow)) return null
  const list = { ...local, description: local.description || null }
  for (const key of ['title', 'description', 'visibility', 'ranked'] as const) {
    const field = choose(
      { title, description, visibility, ranked }[key],
      list[key],
      remote[key],
    )
    if (field === collision) return null
    Object.assign(list, { [key]: field })
  }
  const items = mergedItems(new Map(rows), local.items, remote.items)
  return items ? { ...list, items } : null
}
