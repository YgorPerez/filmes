import { animeIdsOf, resolveOutsideEntries } from './anime-entries.ts'
import { Environment } from '../runtime/EngineError.ts'
import { field, list, jsonText } from '../sources/json.ts'
import { publicAnime } from '../sources/public-anime.ts'
import { Effect } from 'effect'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import type { FilmPage, FilmPageViewer } from './film-page.ts'
import { titleKindOf, titleKindSql } from './title-kind.ts'
import { type SecondTitle, secondOf, titlesSql } from './title.ts'

type Role = 'main' | 'side' | 'recap'
interface Part {
  id: string
  role: Role
  simkl?: string
}
export interface WatchStep extends Part, SecondTitle {
  title: string
  kind: 'film' | 'show'
  seen: boolean
  next: boolean
}

const main = (id: string): Part => ({ id, role: 'main' })
const side = (id: string): Part => ({ id, role: 'side' })
const recap = (id: string): Part => ({ id, role: 'recap' })

// Keep distinct continuities apart, even when Wikidata groups the franchise.
const orders = [
  // Neon Genesis Evangelion
  [main('tt0112159'), recap('tt0169880'), main('tt0169858')],
  // Rebuild of Evangelion
  [main('tt0923811'), main('tt0860906'), main('tt0860907'), main('tt2458948')],
  // Ghost in the Shell and Innocence
  [main('tt0113568'), main('tt0347246')],
  // Vampire Hunter D and Bloodlust
  [main('tt0090248'), main('tt0216651')],
  // Cowboy Bebop
  [main('tt0213338'), side('tt0275277')],
  // Trigun and Badlands Rumble
  [main('tt0251439'), side('tt1703049')],
  // Steins;Gate
  [main('tt1910272'), side('tt2967286'), main('tt5514358')],
  // Fullmetal Alchemist (2003) and Conqueror of Shamballa
  [main('tt0421357'), main('tt0485323')],
  // Fullmetal Alchemist: Brotherhood and The Sacred Star of Milos
  [main('tt1355642'), side('tt1776196')],
  // Madoka Magica and Rebellion
  [main('tt1773185'), main('tt2457282'), side('tt9547400')],
]

const roles = (type: string): [Role, Role] | undefined => {
  switch (type) {
    case 'sequel':
    case 'prequel':
      return ['main', 'main']
    case 'parent story':
      return ['side', 'main']
    case 'full story':
      return ['recap', 'main']
    case 'summary':
    case 'recap':
      return ['main', 'recap']
    case 'side story':
    case 'spin off':
      return ['main', 'side']
    default:
      return undefined
  }
}

function link(id: number, ids: unknown) {
  const slug = jsonText(field(ids, 'slug'))
  return (
    'https://simkl.com/anime/' +
    id +
    (slug ? '/' + encodeURIComponent(slug) : '')
  )
}

type Sequence = [before: string, after: string]

// Follow just this story. Bound both live lookups (through the shared
// Simkl gate) and the number of relations resolved on one page.
const relationsOf = Effect.fnUntraced(function* (
  start: string,
  parts: Map<string, Part>,
  sequence: Sequence[],
) {
  if (!(yield* Environment).animeClients.simkl) return
  const remember = (id: string, role: Role, simkl: string) => {
    const known = parts.get(id)
    if (!known) parts.set(id, { id, role, simkl })
    else {
      if (role === 'recap' || known.role === 'main') known.role = role
      if (simkl.length > known.simkl!.length) known.simkl = simkl
    }
  }
  const queue = new Set([start])
  const visited = new Set<number>()
  for (const title of queue) {
    for (const id of yield* animeIdsOf(title, 'simkl')) {
      if (visited.has(id)) continue
      if (visited.size >= 8) return
      visited.add(id)
      const anime = yield* publicAnime('simkl', id)
      for (const relation of list(field(anime, 'relations')).slice(0, 32)) {
        const type = jsonText(field(relation, 'relation_type'))
          .toLowerCase()
          .replaceAll('_', ' ')
        const pair = roles(type)
        const other = field(relation, 'ids')
        const number = field(other, 'simkl')
        if (!pair || typeof number !== 'number') continue
        const [entry] = yield* resolveOutsideEntries([
          { site: 'simkl', id: number },
        ])
        if (entry?.status !== 'resolved' || entry.title === title) continue
        if (
          orders.some((order) => order.some((part) => part.id === entry.title))
        )
          continue
        queue.add(entry.title)
        remember(title, pair[0], link(id, field(anime, 'ids')))
        remember(entry.title, pair[1], link(number, other))
        if (type === 'prequel') sequence.push([entry.title, title])
        if (type === 'sequel') sequence.push([title, entry.title])
      }
    }
  }
})

// Stable topological order. Release date breaks ties and contradictory cycles.
function followSequence(steps: WatchStep[], sequence: Sequence[]) {
  const remaining = new Set(steps.map((step) => step.id))
  const ordered: WatchStep[] = []
  while (remaining.size) {
    const blocked = new Set(
      sequence.filter(([id]) => remaining.has(id)).map(([, id]) => id),
    )
    const available = steps.filter(({ id }) => remaining.has(id))
    const step = available.find(({ id }) => !blocked.has(id)) ?? available[0]!
    remaining.delete(step.id)
    ordered.push(step)
  }
  return ordered
}

export const watchOrderOf = Effect.fnUntraced(function* (
  page: Pick<FilmPage, 'id' | 'series'> & {
    readonly viewer: Pick<FilmPageViewer, 'person'> | null
  },
) {
  const override = orders.find((order) =>
    order.some(({ id }) => id === page.id),
  )
  const sequence: Sequence[] = []
  const related = new Map<string, Part>()
  if (!override)
    yield* relationsOf(page.id, related, sequence).pipe(
      Effect.timeoutOrElse({
        duration: '3 seconds',
        orElse: () => Effect.logWarning('Simkl watch order', 'timed out'),
      }),
    )
  const parts = override ?? [
    ...related.values(),
    ...page.series.flatMap(({ films }) => films.map(({ id }) => main(id))),
  ]
  if (parts.length < 2) return {}
  const viewer = page.viewer?.person ?? ''
  const rows = yield* (yield* Sqlite).read((db) =>
    db.all(
      `SELECT f.id, ${titlesSql('f')}, ${titleKindSql('f')},
              EXISTS (SELECT 1 FROM ja_vistos v WHERE v.pessoa = ?1 AND v.filme_id = f.id)
              OR (f.kind = 'show' AND EXISTS (SELECT 1 FROM episodios WHERE serie_id = f.id AND temporada > 0)
                  AND NOT EXISTS (SELECT id FROM episodios WHERE serie_id = f.id AND temporada > 0
                                  EXCEPT SELECT episodio_id FROM episodios_vistos WHERE pessoa = ?1 AND serie_id = f.id)) AS seen
         FROM filmes f LEFT JOIN estreias r ON r.filme_id = f.id
        WHERE f.id IN (SELECT value FROM json_each(?2))
        ORDER BY coalesce(r.data, CAST(f.ano AS TEXT)) IS NULL,
                 coalesce(r.data, CAST(f.ano AS TEXT)), f.id`,
      viewer,
      JSON.stringify(parts.map(({ id }) => id)),
    ),
  )
  let watchOrder: WatchStep[] = []
  for (const row of rows) {
    const { kind, anime } = titleKindOf(row)
    const part = parts.find(({ id }) => id === row.id)
    if (anime && part)
      watchOrder.push({
        ...part,
        kind,
        title: text(row, 'titulo'),
        ...secondOf(row),
        seen: row.seen === 1,
        next: false,
      })
  }
  if (override) {
    const rank = (step: Part) => override.findIndex(({ id }) => id === step.id)
    watchOrder.sort((a, b) => rank(a) - rank(b))
  } else if (sequence.length) watchOrder = followSequence(watchOrder, sequence)
  const next = watchOrder.find((step) => !step.seen && step.role === 'main')
  if (next) next.next = true
  return watchOrder.length > 1 ? { watchOrder } : {}
})
