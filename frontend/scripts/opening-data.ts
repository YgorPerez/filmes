// What `opening-times.ts`, `opening-parity.ts` and `opening-browser.ts` run on (#4541, #4544): a made-up Catálogo over
// the engine's fixture, built once per schema into `node_modules/.cache/opening-times`, and one engine per checkout over a
// copy of it.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type * as FilmesEngine from '@filmes/engine'
import type { Engine, Outcome } from '@filmes/engine'
import { REPO } from './db-build.ts'

export const TODAY = '2026-11-20'

// The made-up Catálogo

/** Numbers from 0 to 1, the same in every run (mulberry32). */
const randomFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

const GENRES = 'Drama Comedy Action Crime Thriller Romance Horror Sci-Fi'.split(
  ' ',
)
const TAGS =
  'feel-good funny family sad tense silly suspense violence slow meditative bittersweet scary'.split(
    ' ',
  )
const PEOPLE = ['bruno', 'iara', 'rosa', 'teo']
const LANGUAGES = ['Q5146,pt,português', 'Q1860,en,inglês', 'Q150,fr,francês']
const RATINGS_EACH = 400
const TASTE_USERS = 4000
const TASTE_RATINGS_EACH = 60

/** What writes `films` made-up films into the CSVs of `folder`. Its numbers
 * come in turn, so the same calls in the same order make the same Catálogo. */
function madeUpRows(folder: string, films: number) {
  const random = randomFrom(films)
  const upTo = (most: number) => Math.floor(random() * most)
  const id = (n: number) => `tt${8_000_000 + n}`
  const some = <A>(count: number, one: () => A) => [
    ...new Set(Array.from({ length: count }, one)),
  ]
  const add = (table: string, rows: readonly string[]) =>
    appendFileSync(join(folder, `${table}.csv`), `${rows.join('\n')}\n`)
  const each = (rows: (n: number) => readonly string[]) =>
    Array.from({ length: films }, (_, n) => rows(n)).flat()
  const rating = () => (1 + upTo(9)) / 2 + 0.5
  return { films, random, upTo, id, some, add, each, rating }
}

type MadeUpRows = ReturnType<typeof madeUpRows>

/** The films, and what IMDb and Wikidata say of them. */
function addFilmFacts({
  films,
  random,
  upTo,
  id,
  some,
  add,
  each,
}: MadeUpRows) {
  const names = Math.ceil(films / 4)
  const entity = (n: number) => `Q${8_000_000 + n}`
  const wikidata = `Wikidata,${TODAY}`

  add(
    'filmes',
    each((n) => [
      `${id(n)},Filme ${n},${1950 + upTo(76)},${80 + upTo(90)},${Math.round(1000 * 1000 ** random())},${(5 + 4 * random()).toFixed(1)},film,`,
    ]),
  )
  add(
    'entidades',
    Array.from({ length: names }, (_, n) => `${entity(n)},Nome ${n}`),
  )
  add(
    'arestas',
    each((n) => [
      `${id(n)},diretor,${entity(upTo(names))},${wikidata}`,
      ...some(4, () => entity(upTo(names))).map(
        (name) => `${id(n)},elenco,${name},${wikidata}`,
      ),
      ...some(4, () => entity(upTo(400))).map(
        (theme) => `${id(n)},tema,${theme},${wikidata}`,
      ),
    ]),
  )
  add(
    'generos_imdb',
    each((n) =>
      some(2, () => GENRES[upTo(GENRES.length)]).map(
        (genre, i) => `${id(n)},${i + 1},${genre}`,
      ),
    ),
  )
  add(
    'idiomas_originais',
    each((n) => [`${id(n)},${LANGUAGES[upTo(3)]},${wikidata}`]),
  )
}

/** The tags MovieLens gives them. */
function addTags({ random, upTo, id, some, add, each }: MadeUpRows) {
  add(
    'genoma',
    each((n) =>
      some(5, () => TAGS[upTo(TAGS.length)]).map(
        (tag) =>
          `${id(n)},${tag},${random().toFixed(2)},Tag Genome 2021,2021-12-30`,
      ),
    ),
  )
  add(
    'tags_movielens',
    each((n) =>
      some(4, () => TAGS[upTo(TAGS.length)]).map(
        (tag) => `${id(n)},${tag},${2 + upTo(30)},MovieLens ml-32m,2023-10-13`,
      ),
    ),
  )
}

/** The ratings of the Pessoas and of MovieLens, and the films rated alike. */
function addRatings(rows: MadeUpRows) {
  const { films, random, upTo, id, some, add, each, rating } = rows
  add(
    'vizinhos',
    each((n) =>
      some(20, () => upTo(films))
        .filter((other) => other !== n)
        .map(
          (other) =>
            `${id(n)},${id(other)},${1000 + upTo(4000)},${100 + upTo(900)},MovieLens ml-32m,2023-10-13`,
        ),
    ),
  )
  add(
    'notas',
    PEOPLE.flatMap((person) =>
      some(RATINGS_EACH, () => upTo(films)).map(
        (n) => `${person},${id(n)},${rating()},2025-06-01,Notas inventadas`,
      ),
    ),
  )
  // Popular films have most of the ratings, as in MovieLens.
  add(
    'notas_gosto_movielens',
    Array.from({ length: TASTE_USERS }, (_, user) =>
      some(TASTE_RATINGS_EACH, () => Math.floor(films * random() ** 3)).map(
        (n) => `${1000 + user},${id(n)},${rating()}`,
      ),
    ).flat(),
  )
}

/** Adds `films` made-up films, and what is said of them, to the CSVs of the
 * fixture's Catálogo in `folder`. */
function addFilms(folder: string, films: number) {
  const rows = madeUpRows(folder, films)
  addFilmFacts(rows)
  addTags(rows)
  addRatings(rows)
}

// The versions and their data

type EngineModule = typeof FilmesEngine

export const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(
      `the engine refused: ${outcome.output.error.code}: ${outcome.output.error.message}`,
    )
  return outcome.output
}

export const varsOf = (folder: string) => ({
  FILMES_CONFIG: join(folder, 'config'),
  FILMES_DADOS: join(folder, 'data'),
  FILMES_CATALOGO: join(folder, 'catalog'),
  FILMES_BANCO: join(folder, 'filmes.sqlite'),
  FILMES_CACHE: join(folder, 'sources.sqlite'),
  FILMES_USERS_DB: join(folder, 'users.sqlite'),
  FILMES_DATA_STORE: 'sqlite',
  FILMES_HOJE: TODAY,
  // One that does not exist: the machine's never gets here.
  FILMES_LOCAL: join(folder, 'no-local.toml'),
  // The made-up network takes any key.
  FILMES_OMDB_CHAVE: 'synthetic',
  FILMES_TMDB_CHAVE: 'synthetic',
  FILMES_DDD_CHAVE: 'synthetic',
})

/** Puts in `work` what a build reads: the configuration of `checkout`, its
 * fixture with `films` made-up films, and the data in a git repository. */
function copyInputs(checkout: string, work: string, films: number) {
  const fixture = join(checkout, 'tests/fixture')
  cpSync(join(checkout, 'config'), join(work, 'config'), {
    recursive: true,
    // The machine's paths, and a batch only a real rebuild reads.
    filter: (path) =>
      !['local.toml', 'model-tags.jsonl'].includes(basename(path)),
  })
  cpSync(join(fixture, 'config'), join(work, 'config'), { recursive: true })
  cpSync(join(fixture, 'dados'), join(work, 'data'), { recursive: true })
  cpSync(join(fixture, 'catalogo'), join(work, 'catalog'), {
    recursive: true,
  })
  if (films > 0) addFilms(join(work, 'catalog'), films)
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: join(work, 'data') })
  git('init', '--quiet')
  git('add', '--all')
  git(
    '-c',
    'user.name=Synthetic',
    '-c',
    'user.email=none@example.org',
    'commit',
    '--quiet',
    '--no-verify',
    '-m',
    'synthetic data',
  )
}

/** Builds the database of `work` from its inputs, and takes its data into
 * `users.sqlite`. */
async function buildIn(
  work: string,
  { makeEngine, rebuild, importData }: EngineModule,
) {
  const { FILMES_DATA_STORE: _, ...folderStore } = varsOf(work)
  const builder = makeEngine(folderStore, { nightly: false })
  valueOf(await builder.run(rebuild))
  await builder.dispose()
  const importer = makeEngine(varsOf(work), { nightly: false })
  valueOf(await importer.run(importData(join(work, 'data'))))
  await importer.dispose()
}

/** The database of `films` made-up films over the fixture, built by the
 * engine of `checkout` unless one of its schema is there. */
async function builtData(
  checkout: string,
  module: EngineModule,
  films: number,
  fresh: boolean,
) {
  const key = createHash('sha256')
    .update(readFileSync(import.meta.filename))
    .update(
      readFileSync(
        join(checkout, 'packages/engine/src/rebuild/schema-version.ts'),
      ),
    )
    .digest('hex')
    .slice(0, 12)
  const cache = join(REPO, 'node_modules/.cache/opening-times')
  const built = join(cache, `${films}-${key}`)
  if (existsSync(built) && !fresh) return built
  console.error(`building ${films} made-up films over the fixture...`)
  mkdirSync(cache, { recursive: true })
  const work = mkdtempSync(join(cache, '.build-'))
  try {
    copyInputs(checkout, work, films)
    await buildIn(work, module)
    rmSync(built, { recursive: true, force: true })
    renameSync(work, built)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  return built
}

export interface Version {
  readonly name: string
  readonly module: EngineModule
  readonly engine: Engine
  /** Another engine on the same data, as a process that just started. */
  readonly start: () => Engine
  readonly folder: string
  /** Whether it hears the times. */
  readonly listens: boolean
  /** Whether the film of `changeTaste` is on Bruno's Watchlist. */
  readonly wanted: { now: boolean }
  /** Whether the Presente's Trakt is connected in the case going on. */
  readonly trakt: { on: boolean }
}

export async function openVersion(
  checkout: string,
  films: number,
  fresh: boolean,
): Promise<Version> {
  const url = pathToFileURL(join(checkout, 'packages/engine/src/index.ts'))
  const module = (await import(url.href)) as EngineModule
  const built = await builtData(checkout, module, films, fresh)
  const folder = mkdtempSync(join(tmpdir(), 'opening-times-'))
  cpSync(built, folder, {
    recursive: true,
    filter: (path) => !['data', 'catalog'].includes(basename(path)),
  })
  const trakt = { on: false }
  const start = () =>
    module.makeEngine(varsOf(folder), {
      nightly: false,
      trakt: {
        clientId: 'synthetic',
        accessToken: async (person) =>
          trakt.on && person === 'iara' ? 'synthetic' : null,
      },
    })
  const name = checkout === REPO ? 'this checkout' : basename(checkout)
  return {
    name,
    module,
    start,
    engine: start(),
    folder,
    trakt,
    wanted: { now: false },
    listens: true,
  }
}

/** Bruno puts a film the lists give him on his Watchlist, or takes it out:
 * new data each time, which moves the film. */
export async function changeTaste({ engine, module, wanted }: Version) {
  wanted.now = !wanted.now
  const { watchlistAdd, watchlistRemove } = module
  const change = { person: 'bruno', film: 'tt9001101' }
  valueOf(
    await (wanted.now
      ? engine.run(watchlistAdd(change))
      : engine.run(watchlistRemove(change))),
  )
}

/** `run` for each item, one after the other: two at once would share the
 * thread, and neither time would be its own. */
export const inTurn = <A>(
  items: readonly A[],
  run: (item: A) => Promise<void>,
) =>
  items.reduce(
    (before, item) => before.then(() => run(item)),
    Promise.resolve(),
  )

// The tables

/** The value of `sorted` that `part` of them do not pass. */
const at = (sorted: readonly number[], part: number) =>
  sorted[Math.max(0, Math.ceil(part * sorted.length) - 1)] ?? 0

const row = (cells: readonly (string | number)[]) => `| ${cells.join(' | ')} |`

/** A row of `labels` and the size, median, p95 and worst of `values`. */
export const timesRow = (
  labels: readonly string[],
  values: readonly number[],
) => {
  const sorted = [...values].sort((a, b) => a - b)
  const shown = [at(sorted, 0.5), at(sorted, 0.95), at(sorted, 1)]
  return row([...labels, values.length, ...shown.map((ms) => ms.toFixed(1))])
}

/** The head of a table of such rows. */
export const header = (labels: readonly string[]) => {
  const cells = [...labels, 'n', 'median', 'p95', 'worst']
  return [row(cells), row(cells.map(() => '---'))]
}
