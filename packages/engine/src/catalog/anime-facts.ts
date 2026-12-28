import { Effect } from 'effect'
import { factId } from '../compat/text.ts'
import { Environment } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { field, list } from '../sources/json.ts'
import { getJson, Transport } from '../sources/Source.ts'
import { failureKind } from '../sources/failure.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { animeCredits, binding, visible } from './anime-credits.ts'
import { WDQS } from './dumps.ts'
import { ANIME_SQL } from './title-kind.ts'

export interface AnimeFact {
  readonly id: string
  readonly name: string
  readonly factId: string
  readonly source: string
  readonly date: string
}

export interface AnimeFacts {
  readonly sourceWorks: readonly (AnimeFact & {
    readonly kind?: string
    readonly authors?: readonly string[]
  })[]
  readonly studios: readonly AnimeFact[]
  readonly demographics: readonly AnimeFact[]
  readonly voices: readonly (AnimeFact & {
    readonly characters: readonly string[]
    readonly credits: readonly AnimeFact[]
  })[]
}

// A switch turned off must hide its contributions even before the cache expires.
const store = Effect.map(Environment, ({ sourceKeys }) =>
  [
    'anime-facts',
    ...(sourceKeys.FILMES_ANNICT_CHAVE ? ['annict'] : []),
    ...(sourceKeys.FILMES_TMDB_CHAVE ? ['tmdb'] : []),
  ].join('-'),
)
const catalog = Effect.fnUntraced(function* (title?: string) {
  const sqlite = yield* Sqlite
  return yield* sqlite.read((db) =>
    db.all(
      `SELECT f.id,f.titulo FROM filmes f WHERE ${title === undefined ? '' : 'f.id=? AND '}${ANIME_SQL} ORDER BY f.id`,
      ...(title === undefined ? [] : [title]),
    ),
  )
})

const localFacts = Effect.fnUntraced(function* (title: string) {
  const rows = yield* (yield* Sqlite).read((db) =>
    db.all(
      `SELECT a.*,COALESCE(NULLIF(r.pt,''),NULLIF(r.en,''),NULLIF(r.mul,''),e.rotulo) AS name
 FROM arestas a JOIN entidades e ON a.entidade_id=e.id LEFT JOIN rotulos_wikidata r ON r.item=e.id
 WHERE filme_id=? AND predicado IN ('baseado_em','estudio') ORDER BY e.id`,
      title,
    ),
  )
  const facts = (role: string) =>
    rows.flatMap((row) => {
      const name = text(row, 'name')
      return text(row, 'predicado') === role && visible(name)
        ? [
            {
              id: text(row, 'entidade_id'),
              name,
              factId: text(row, 'fato_id'),
              source: text(row, 'fonte'),
              date: text(row, 'data'),
            },
          ]
        : []
    })
  return {
    sourceWorks: facts('baseado_em'),
    studios: facts('estudio'),
    demographics: [],
    voices: [],
  } satisfies AnimeFacts
})

/** The same private, dated facts for the title page and catalogue-wide filters. */
const readFacts = Effect.fnUntraced(function* (titles: readonly string[]) {
  const cache = yield* SourceCache
  const stored = yield* cache.readMany(yield* store, titles, (yield* Run).today)
  const index = new Map<string, AnimeFacts>()
  for (const title of titles) {
    const facts = stored.get(title)?.body as AnimeFacts | undefined
    index.set(title, facts ?? (yield* localFacts(title)))
  }
  return index
})

export const animeFacts = Effect.fnUntraced(function* (title: string) {
  if (!(yield* catalog(title)).length) return null
  return (yield* readFacts([title])).get(title) ?? null
})

// Keep only searchable values, never the detailed credits of every title.
const searchable = (entries: Iterable<readonly [string, unknown]>) => {
  const actors = new Map<string, { name: string; titles: string[] }>()
  const titles = new Map<
    string,
    { sources: string[]; demographics: { id: string; name: string }[] }
  >()
  for (const [title, body] of entries) {
    const facts = body as AnimeFacts
    titles.set(title, {
      sources: facts.sourceWorks.flatMap(({ kind }) => (kind ? [kind] : [])),
      demographics: facts.demographics.map(({ id, name }) => ({ id, name })),
    })
    for (const { id, name } of facts.voices) {
      const actor = actors.get(id) ?? { name, titles: [] }
      actor.titles.push(title)
      actors.set(id, actor)
    }
  }
  return { actors, titles }
}

export const cachedAnimeFacts = Effect.gen(function* () {
  return yield* (yield* SourceCache).index(
    yield* store,
    (yield* Run).today,
    searchable,
  )
})
export const voiceIndex = Effect.map(cachedAnimeFacts, ({ actors }) => actors)

export const animeFactIndex = Effect.gen(function* () {
  return yield* readFacts((yield* catalog()).map((row) => text(row, 'id')))
})

const query = (
  titles: readonly string[],
) => `PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX p: <http://www.wikidata.org/prop/>
PREFIX ps: <http://www.wikidata.org/prop/statement/>
PREFIX pq: <http://www.wikidata.org/prop/qualifier/>
SELECT DISTINCT ?title ?role ?item ?name ?kind ?author ?original ?ja ?number ?character WHERE {
 VALUES ?title { ${titles.map((id) => JSON.stringify(id)).join(' ')} }
 ?film wdt:P345 ?title .
 {
   ?film wdt:P144 ?item . BIND("work" AS ?role)
   OPTIONAL { ?item wdt:P50/rdfs:label ?author . FILTER(LANG(?author)="en") }
   OPTIONAL { ?item wdt:P31/rdfs:label ?kind . FILTER(LANG(?kind)="en") }
 } UNION {
   ?film wdt:P144?/(wdt:P136|wdt:P2360|wdt:P31) ?item . BIND("audience" AS ?role)
 }
 UNION {
   ?film p:P725 ?credit . ?credit ps:P725 ?item . BIND("voice" AS ?role)
   OPTIONAL { ?credit pq:P453/rdfs:label ?character . FILTER(LANG(?character)="en") }
 } UNION {
   ?film wdt:P272 ?item . BIND("studio" AS ?role)
 } UNION {
   ?film wdt:P161 ?item . BIND("cast" AS ?role)
 }
 OPTIONAL { ?film rdfs:label ?original . FILTER(LANG(?original)="ja") }
 OPTIONAL { ?item rdfs:label ?name . FILTER(LANG(?name)="en") }
 OPTIONAL { ?item rdfs:label ?ja . FILTER(LANG(?ja)="ja") }
 OPTIONAL { ?item wdt:P4985 ?number }
} ORDER BY ?title ?item ?kind`

const wikidata = Effect.fnUntraced(function* (titles: readonly string[]) {
  const run = yield* Run
  if (yield* run.isSourceDisabled('anime-wikidata')) return []
  const profile = { folder: 'anime', id: 'anime-wikidata', notFound: null }
  const url = WDQS + '?' + new URLSearchParams({ query: query(titles) })
  const body = yield* (yield* Transport)
    .answer(
      profile,
      `facts-${titles[0]}`,
      getJson(url, {
        Accept: 'application/sparql-results+json',
        'User-Agent': 'filmes/0.1 (https://github.com/YgorPerez/filmes)',
      }),
    )
    .pipe(
      Effect.catchTag('SourceFailure', (error) =>
        Effect.as(run.disableSource(profile.id, failureKind(error)), null),
      ),
    )
  const rows = field(field(body, 'results'), 'bindings')
  if (!Array.isArray(rows)) {
    if (!(yield* run.isSourceDisabled(profile.id)))
      yield* run.disableSource(profile.id, 'invalid_response')
    return []
  }
  return list(rows)
})

const fromSource = (
  title: string,
  role: string,
  id: string,
  name: string,
  source: string,
  date: string,
  sourceId = id,
): AnimeFact => ({
  id,
  name,
  source,
  date,
  factId: factId('anime', title, role, sourceId, source, date),
})

const audiences = new Map([
  ['seinen', 'Seinen'],
  ['shonen', 'Shōnen'],
  ['shojo', 'Shōjo'],
  ['josei', 'Josei'],
  ['kodomo', 'Kodomo'],
])

const supplement = (
  title: string,
  local: AnimeFacts,
  rows: readonly unknown[],
  day: string,
): AnimeFacts => {
  const works = new Map<string, AnimeFacts['sourceWorks'][number]>(
    local.sourceWorks.map((work) => [work.id, work]),
  )
  const studios = new Map(local.studios.map((studio) => [studio.id, studio]))
  const demographics = new Map<string, AnimeFact>()
  for (const row of rows) {
    const id = binding(row, 'item').split('/').at(-1) ?? ''
    const name = binding(row, 'name')
    if (!visible(name) || !/^Q\d+$/.test(id)) continue
    const role = binding(row, 'role')
    if (role === 'work') {
      const kind = binding(row, 'kind')
      const work: AnimeFacts['sourceWorks'][number] =
        works.get(id) ?? fromSource(title, role, id, name, 'Wikidata', day)
      const author = binding(row, 'author')
      works.set(id, {
        ...work,
        ...(visible(kind) && { kind: kind.replace(/ series$/u, '') }),
        ...(visible(author) && {
          authors: [...new Set([...(work.authors ?? []), author])],
        }),
      })
    } else if (role === 'studio' && !studios.has(id)) {
      studios.set(id, fromSource(title, role, id, name, 'Wikidata', day))
    } else if (role === 'audience') {
      const key = name
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/ (manga|anime)$/u, '')
      const audience = audiences.get(key)
      if (audience)
        demographics.set(
          key,
          fromSource(title, role, key, audience, 'Wikidata', day),
        )
    }
  }
  return {
    ...local,
    studios: [...studios.values()],
    sourceWorks: [...works.values()],
    demographics: [...demographics.values()],
  }
}

const completeFacts = Effect.fnUntraced(function* (
  title: string,
  name: string,
  own: readonly unknown[],
  day: string,
) {
  const base = supplement(title, yield* localFacts(title), own, day)
  const { studios, roles, people } = yield* animeCredits(title, name, own)
  const all = new Map(base.studios.map((studio) => [studio.id, studio]))
  for (const { id, name, date, sourceId } of studios)
    if (!all.has(id))
      all.set(id, fromSource(title, 'studio', id, name, 'TMDB', date, sourceId))
  const voices: AnimeFacts['voices'][number][] = []
  for (const [id, person] of people) {
    const parts = roles.filter((role) => role.id === id)
    const [first] = parts
    if (!first) continue
    const credits = parts
      .filter((part) => visible(part.character))
      .map((part) =>
        fromSource(
          title,
          'character-' + part.character,
          id,
          part.character,
          part.source,
          part.date,
          part.sourceId,
        ),
      )
    voices.push({
      ...fromSource(
        title,
        'voice',
        id,
        person.name,
        first.source,
        first.date,
        first.sourceId,
      ),
      characters: [...new Set(credits.map((credit) => credit.name))],
      credits,
    })
  }
  return { ...base, studios: [...all.values()], voices }
})

/** Refresh unopened pages too. The private cache survives a catalogue rebuild. */
export const updateAnimeFacts = Effect.gen(function* () {
  const run = yield* Run
  const cache = yield* SourceCache
  const films = new Map(
    (yield* catalog()).map((row) => [text(row, 'id'), text(row, 'titulo')]),
  )
  const titles = [...films.keys()]
  const current = yield* cache.readMany(yield* store, titles, run.today)
  const missing = titles.filter((id) => !current.has(id))
  for (let i = 0; i < missing.length; i += 100) {
    const batch = missing.slice(i, i + 100)
    const rows = yield* wikidata(batch)

    for (const title of batch) {
      const own = rows.filter((row) => binding(row, 'title') === title)
      const facts = yield* completeFacts(
        title,
        films.get(title)!,
        own,
        run.today,
      )
      yield* cache.write(
        yield* store,
        title,
        facts,
        run.today,
        (yield* run.failure) ? 1 : 30,
      )
    }
  }
  const index = yield* readFacts(titles)
  const count = (key: keyof AnimeFacts) =>
    [...index.values()].filter((facts) => facts[key].length > 0).length
  return {
    titles: titles.length,
    sourceWorks: count('sourceWorks'),
    studios: count('studios'),
    demographics: count('demographics'),
    voices: count('voices'),
    failure: yield* run.failure,
  }
})
