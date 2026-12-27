import { animeIdsOf, resolveOutsideEntries } from './anime-entries.ts'
import { Environment } from '../runtime/EngineError.ts'
import { field, list, jsonText } from '../sources/Source.ts'
import { publicAnime } from '../sources/public-anime.ts'
import { Effect } from 'effect'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import type { FilmPage } from './film-page.ts'
import { titleKindOf, titleKindSql } from './title-kind.ts'
import { displayTitleSql } from './title.ts'

type Role = 'main' | 'side' | 'recap'
interface Part {
  id: string
  role: Role
  simkl?: string
}
export interface WatchStep extends Part {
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

const roles = (relation: unknown): [Role, Role] | undefined => {
  switch (
    jsonText(field(relation, 'relation_type'))
      .toLowerCase()
      .replaceAll('_', ' ')
  ) {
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

const relationsOf = Effect.fnUntraced(function* (title: string) {
  const parts: Part[] = []
  if (!(yield* Environment).animeClients.simkl) return parts
  const ids = yield* animeIdsOf(title, 'simkl')
  for (const id of ids) {
    const anime = yield* publicAnime('simkl', id)
    const relations = list(field(anime, 'relations'))
    for (const relation of relations) {
      const pair = roles(relation)
      const other = field(relation, 'ids')
      const number = field(other, 'simkl')
      if (!pair || typeof number !== 'number') continue
      const [entry] = yield* resolveOutsideEntries([
        { site: 'simkl', id: number },
      ])
      if (entry?.status !== 'resolved' || entry.title === title) continue
      const [current, role] = pair
      if (!parts.length)
        parts.push({
          id: title,
          role: current,
          simkl: link(id, field(anime, 'ids')),
        })
      else if (current !== 'main') parts[0]!.role = current
      parts.push({ id: entry.title, role, simkl: link(number, other) })
    }
  }
  return parts
})

export const watchOrderOf = Effect.fnUntraced(function* (
  page: Pick<FilmPage, 'id' | 'series' | 'viewer'>,
) {
  const override = orders.find((order) =>
    order.some(({ id }) => id === page.id),
  )
  const parts = override ?? [
    ...(yield* relationsOf(page.id)),
    ...page.series.flatMap(({ films }) => films.map(({ id }) => main(id))),
  ]
  if (parts.length < 2) return {}
  const viewer = page.viewer?.person ?? ''
  const rows = yield* (yield* Sqlite).read((db) =>
    db.all(
      `SELECT f.id, ${displayTitleSql('f')} AS title, ${titleKindSql('f')},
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
  const watchOrder: WatchStep[] = []
  for (const row of rows) {
    const { kind, anime } = titleKindOf(row)
    const part = parts.find(({ id }) => id === row.id)
    if (anime && part)
      watchOrder.push({
        ...part,
        kind,
        title: text(row, 'title'),
        seen: row.seen === 1,
        next: false,
      })
  }
  if (override) {
    const rank = (step: Part) => override.findIndex(({ id }) => id === step.id)
    watchOrder.sort((a, b) => rank(a) - rank(b))
  }
  const next = watchOrder.find((step) => !step.seen && step.role === 'main')
  if (next) next.next = true
  return watchOrder.length > 1 ? { watchOrder } : {}
})
