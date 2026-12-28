import { Effect, Redacted } from 'effect'
import { Environment } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { field, jsonText, list } from '../sources/json.ts'
import { postJson, Transport } from '../sources/Source.ts'
import { failureKind, SourceFailure } from '../sources/failure.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { animeIdsOf } from './anime-entries.ts'
import { tmdbMatches, tmdbLink, tmdbEntryId } from './tmdb-credits.ts'

const value = (row: unknown, key: string) => jsonText(field(row, key)).trim()
export const binding = (row: unknown, key: string) =>
  value(field(row, key), 'value')
export const visible = (name: string) =>
  /\p{Script=Latin}/u.test(name) &&
  !/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(name)
const normalized = (name: string) =>
  name.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')

const annict = Effect.fnUntraced(function* (title: string, name: string) {
  const { sourceKeys } = yield* Environment
  const key = sourceKeys.FILMES_ANNICT_CHAVE
  const run = yield* Run
  if (!key || (yield* run.isSourceDisabled('annict'))) return []
  const ids = yield* animeIdsOf(title, 'mal')
  if (!ids.length) return []
  // A title only finds candidates. The id map decides which casts belong.
  const query = `query($titles:[String!]!){
 searchWorks(titles:$titles,first:10){ nodes { malAnimeId casts(first:100){nodes{
 person{name nameEn} character{nameEn}
 }} } }
 }`
  // Spread a first catalogue load over time, below the 600/minute authenticated limit.
  const live = Effect.delay(
    postJson(
      'https://api.annict.com/graphql',
      {
        'User-Agent': 'filmes/0.1 (https://github.com/YgorPerez/filmes)',
        Authorization: `Bearer ${Redacted.value(key)}`,
      },
      JSON.stringify({ query, variables: { titles: [name] } }),
    ),
    '1 second',
  ).pipe(
    Effect.mapError((error) =>
      error.reason === 'HTTP 429'
        ? new SourceFailure({ reason: error.reason, transient: false })
        : error,
    ),
  )
  const body = yield* (yield* Transport)
    .answer(
      { folder: 'anime', id: 'annict', notFound: null },
      'annict-' + title,
      live,
    )
    .pipe(
      Effect.catchTag('SourceFailure', (error) =>
        Effect.as(run.disableSource('annict', failureKind(error)), null),
      ),
    )
  const nodes = field(field(field(body, 'data'), 'searchWorks'), 'nodes')
  if (!Array.isArray(nodes) || list(field(body, 'errors')).length) {
    if (!(yield* run.isSourceDisabled('annict')))
      yield* run.disableSource('annict', 'invalid_response')
    return []
  }
  return list(nodes).flatMap((work) =>
    ids.includes(Number(field(work, 'malAnimeId')))
      ? list(field(field(work, 'casts'), 'nodes'))
      : [],
  )
})

interface Person {
  readonly id: string
  readonly name: string
}

export const animeCredits = Effect.fnUntraced(function* (
  title: string,
  name: string,
  rows: readonly unknown[],
) {
  const today = (yield* Run).today
  const people = new Map<string, Person>()
  const aliases = new Map<string, Set<string>>()
  const remember = (person: Person, ...names: string[]) => {
    if (visible(person.name) && !people.has(person.id))
      people.set(person.id, person)
    for (const alias of [person.name, ...names]
      .map(normalized)
      .filter(Boolean)) {
      const ids = aliases.get(alias) ?? new Set<string>()
      ids.add(person.id)
      aliases.set(alias, ids)
    }
  }
  const unique = (...names: string[]) => {
    const ids = new Set(
      names.flatMap((alias) => [...(aliases.get(normalized(alias)) ?? [])]),
    )
    return ids.size === 1 ? [...ids][0] : undefined
  }
  const roles: Array<{
    id: string
    sourceId?: string
    character: string
    source: string
    date: string
  }> = []
  const links = new Map<number, string>()
  let original = name
  for (const row of rows) {
    const role = binding(row, 'role')
    if (binding(row, 'original')) original = binding(row, 'original')
    if (role !== 'voice' && role !== 'cast') continue
    const id = binding(row, 'item').split('/').at(-1) ?? ''
    if (!/^Q\d+$/.test(id)) continue
    remember({ id, name: binding(row, 'name') }, binding(row, 'ja'))
    const number = Number(binding(row, 'number'))
    if (number > 0) links.set(number, id)
    if (role === 'voice')
      roles.push({
        id,
        character: binding(row, 'character'),
        source: 'Wikidata',
        date: today,
      })
  }
  const answer = yield* (yield* Tmdb).animeCredits(title)
  const entries = (items: unknown) =>
    list(items).flatMap((item) => {
      const id = Number(field(item, 'id'))
      return Number.isSafeInteger(id) && id > 0
        ? [{ id, name: value(item, 'name'), item }]
        : []
    })
  const cast = entries(field(field(answer?.body, 'credits'), 'cast'))
  const companies = entries(field(answer?.body, 'production_companies'))
  const matched = yield* (yield* Sqlite).read((db) =>
    Effect.all({
      people: tmdbMatches(
        db,
        'person',
        cast.map((person) => person.id),
      ),
      companies: tmdbMatches(
        db,
        'company',
        companies.map((company) => company.id),
      ),
    }),
  )
  const date = answer?.fetchedOn ?? today
  const studios = companies
    .map((company) => ({
      ...tmdbLink('company', company, matched.companies),
      sourceId: tmdbEntryId('company', company.id),
      date,
    }))
    .filter((studio) => visible(studio.name))
  // Resolve names in both directions before adding any TMDB aliases.
  const named = cast.map((member) =>
    unique(value(member.item, 'original_name'), member.name),
  )
  const matches = new Map<string, Set<number>>()
  cast.forEach(({ id }, i) => {
    const candidate = named[i]
    if (!candidate) return
    const ids = matches.get(candidate) ?? new Set<number>()
    ids.add(id)
    matches.set(candidate, ids)
  })
  for (const [i, member] of cast.entries()) {
    const person = tmdbLink('person', member, matched.people)
    const originalName = value(member.item, 'original_name')
    const candidate = named[i]
    const byName =
      person.id.startsWith('tmdb-person-') &&
      candidate &&
      matches.get(candidate)?.size === 1
        ? candidate
        : undefined
    const id = links.get(member.id) ?? byName ?? person.id
    remember({ id, name: person.name }, member.name, originalName)
    const character = value(member.item, 'character').replace(
      /\s*\((voice|voz)\)$/iu,
      '',
    )
    roles.push({
      id,
      sourceId: tmdbEntryId('person', member.id),
      character,
      source: 'TMDB',
      date,
    })
  }
  for (const entry of yield* annict(title, original)) {
    const person = field(entry, 'person')
    const id = unique(value(person, 'name'), value(person, 'nameEn'))
    const character = value(field(entry, 'character'), 'nameEn')
    if (id && visible(character))
      roles.push({ id, character, source: 'Annict', date: today })
  }
  return { studios, roles, people }
})
