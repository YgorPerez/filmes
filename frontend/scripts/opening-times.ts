// `pnpm opening:times` (#4541, spec #4540): how long opening a new Session takes, stage by stage, on synthetic data and
// with a made-up network. It is not a test: its numbers go in an issue, with the machine they came from, and nothing
// fails for being slow.
//
//   pnpm opening:times                                  # this checkout, about a minute after the first build
//   pnpm opening:times --rounds 100 --cases cold,prepared
//   pnpm opening:times --engine <checkout> --engine .   # two versions, taking turns
//   pnpm opening:times --unmeasured                     # also this one with nobody listening: what measuring costs
//
// `--films 0,20000` says the Catálogos: the engine's fixture with that many made-up films over it (0 is the fixture
// alone). Each is built once per schema into `node_modules/.cache/opening-times`; `--fresh` builds it again. Every round
// runs each case once in each version, the first one changing from round to round. An engine from before #4541 says only
// its totals. The process is warm and has one thread, as the site's, but the machine, the disk and the data are not
// production's: a number compares versions, it does not predict the site.
//
// Runs on plain `node`, which reads TypeScript by itself.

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
import { cpus, tmpdir, totalmem } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate as turn, setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type * as FilmesEngine from '@filmes/engine'
import type { Engine, OpeningTimes, Outcome } from '@filmes/engine'
import { REPO } from './db-build.ts'

const TODAY = '2026-11-20'
/** How long the made-up network takes to answer. */
const NETWORK_MS = 50
const WARM_UP_ROUNDS = 3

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

const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(
      `the engine refused: ${outcome.output.error.code}: ${outcome.output.error.message}`,
    )
  return outcome.output
}

const varsOf = (folder: string) => ({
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

/** The one film the made-up Trakt has seen her watch. */
const WATCHED = {
  id: 1,
  watched_at: '2026-01-02T20:00:00.000Z',
  action: 'watch',
  type: 'movie',
  movie: {
    title: 'O Farol de Areia',
    year: 2012,
    ids: { trakt: 1, slug: 'o-farol-de-areia', imdb: 'tt9000101' },
  },
}

const answerOf = (url: string) => {
  if (url.startsWith('https://www.omdbapi.com/'))
    return { Response: 'True', Metascore: '70' }
  if (url.startsWith('https://api.trakt.tv/'))
    return /\/history(\/movies)?\?/.test(url) ? [WATCHED] : []
  return { movie_results: [], tv_results: [] }
}

/** The only network there is: no answer comes from outside. OMDb and TMDB know
 * little of any film, and Trakt says the same each time. */
const madeUpNetwork: typeof globalThis.fetch = async (input) => {
  await sleep(NETWORK_MS)
  const url = input instanceof Request ? input.url : String(new URL(input))
  return new Response(JSON.stringify(answerOf(url)))
}

interface Version {
  readonly name: string
  readonly module: EngineModule
  readonly engine: Engine
  /** Another engine on the same data, as a process that just started. */
  readonly start: () => Engine
  readonly folder: string
  /** Whether it hears the times. */
  readonly listens: boolean
  /** Whether the Presente's Trakt is connected in the case going on. */
  readonly trakt: { on: boolean }
}

async function openVersion(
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
    listens: true,
  }
}

// The cases

interface Sample {
  readonly ms: number
  readonly times: OpeningTimes | undefined
}

let asked = 0
/** A request nobody made before, so nothing is kept for it. */
const newRequest = () => ({
  attendees: ['bruno', 'iara'],
  moods: ['leve'],
  request: `pedido inventado ${++asked}`,
})

type Request = ReturnType<typeof newRequest>

const prepare = ({ engine, module }: Version, request: Request) =>
  engine.run(module.prepareSession(request), { owner: 'bruno' })

async function open(
  { engine, module, listens }: Version,
  request: Request,
): Promise<Sample> {
  let times: OpeningTimes | undefined
  const began = performance.now()
  const outcome = await engine.run(module.recommendSession(request), {
    owner: 'bruno',
    ...(listens && { onOpening: (said) => (times = said) }),
  })
  const ms = performance.now() - began
  valueOf(outcome)
  return { ms, times }
}

/** What is measured, by name. A case prepares what it needs and gives the open
 * it is about; what the sources answered is kept from one to the next, as on
 * the site, unless it says otherwise. */
const CASES: Readonly<Record<string, (version: Version) => Promise<Sample>>> = {
  /** Nothing is ready. */
  cold: (version) => open(version, newRequest()),
  /** The list was prepared, and nothing changed since. */
  prepared: async (version) => {
    const request = newRequest()
    valueOf(await prepare(version, request))
    return open(version, request)
  },
  /** Asked just after the preparation of the same request began. */
  during: async (version) => {
    const request = newRequest()
    const preparing = prepare(version, request)
    await turn()
    const sample = await open(version, request)
    valueOf(await preparing)
    return sample
  },
  /** The first open of a process, with nothing kept from any source. */
  first: async (version) => {
    const engine = version.start()
    try {
      const kept = new DatabaseSync(join(version.folder, 'sources.sqlite'))
      kept.exec('DELETE FROM respostas')
      kept.close()
      return await open({ ...version, engine }, newRequest())
    } finally {
      await engine.dispose()
    }
  },
  /** Prepared, and then a Presente's Trakt is read and has nothing new: this
   * open keeps the list only if that read changes no data. */
  'prepared-trakt-same': async (version) => {
    version.trakt.on = true
    try {
      await open(version, newRequest())
      const request = newRequest()
      valueOf(await prepare(version, request))
      return await open(version, request)
    } finally {
      version.trakt.on = false
    }
  },
}

// The report

/** The value of `sorted` that `part` of them do not pass. */
const at = (sorted: readonly number[], part: number) =>
  sorted[Math.max(0, Math.ceil(part * sorted.length) - 1)] ?? 0

const row = (cells: readonly (string | number)[]) => `| ${cells.join(' | ')} |`

const timesRow = (labels: readonly string[], values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const shown = [at(sorted, 0.5), at(sorted, 0.95), at(sorted, 1)]
  return row([...labels, values.length, ...shown.map((ms) => ms.toFixed(1))])
}

const header = (labels: readonly string[]) => {
  const cells = [...labels, 'n', 'median', 'p95', 'worst']
  return [row(cells), row(cells.map(() => '---'))]
}

/** Each stage of `all`, its own work apart from its wait for the sources. */
function stageRows(labels: readonly string[], all: readonly OpeningTimes[]) {
  const names = [
    ...new Set(all.flatMap((t) => t.stages.map(({ stage }) => stage))),
  ]
  const stageMs = (key: 'ms' | 'sourceMs', name: string) =>
    all.map((t) => t.stages.find(({ stage }) => stage === name)?.[key] ?? 0)
  return [
    ...names.flatMap((name) => {
      const waits = stageMs('sourceMs', name)
      return [
        timesRow([...labels, name], stageMs('ms', name)),
        ...(waits.some((ms) => ms > 0)
          ? [timesRow([...labels, `${name}, waiting for sources`], waits)]
          : []),
      ]
    }),
    timesRow(
      [...labels, 'no stage'],
      all.map((t) => t.restMs),
    ),
  ]
}

const report = (
  versions: readonly Version[],
  samples: ReadonlyMap<string, readonly Sample[]>,
  cases: readonly string[],
) => {
  const each = cases.flatMap((name) =>
    versions.map((version) => {
      const all = samples.get(`${name}\0${version.name}`) ?? []
      const times = all.flatMap((sample) => sample.times ?? [])
      const lists = [...new Set(times.map(({ list }) => list))]
      return { labels: [name, version.name], all, times, lists }
    }),
  )
  return [
    'The whole open, in ms:',
    '',
    ...header(['case', 'version', 'list']),
    ...each.map(({ labels, all, lists }) =>
      timesRow(
        [...labels, lists.join('/') || '?'],
        all.map(({ ms }) => ms),
      ),
    ),
    '',
    'By stage, in ms:',
    '',
    ...header(['case', 'version', 'stage']),
    ...each.flatMap(({ labels, times }) =>
      times.length === 0 ? [] : stageRows(labels, times),
    ),
  ].join('\n')
}

// The run

/** `run` for each item, one after the other: two at once would share the
 * thread, and neither time would be its own. */
const inTurn = <A>(items: readonly A[], run: (item: A) => Promise<void>) =>
  items.reduce(
    (before, item) => before.then(() => run(item)),
    Promise.resolve(),
  )

/** `versions` with another one first in each round. */
const rotated = (versions: readonly Version[], round: number) => {
  const first = round % versions.length
  return [...versions.slice(first), ...versions.slice(0, first)]
}

async function measure(
  versions: readonly Version[],
  cases: readonly string[],
  rounds: number,
) {
  const samples = new Map<string, Sample[]>()
  const turns = Array.from({ length: WARM_UP_ROUNDS + rounds }, (_, round) =>
    cases.flatMap((name) =>
      rotated(versions, round).map((version) => ({ round, name, version })),
    ),
  ).flat()
  await inTurn(turns, async ({ round, name, version }) => {
    const sample = await CASES[name]!(version)
    const key = `${name}\0${version.name}`
    if (round >= WARM_UP_ROUNDS)
      samples.set(key, [...(samples.get(key) ?? []), sample])
  })
  return samples
}

const { values: asks } = parseArgs({
  options: {
    engine: { type: 'string', multiple: true, default: [REPO] },
    films: { type: 'string', default: '0,20000' },
    rounds: { type: 'string', default: '10' },
    cases: { type: 'string', default: Object.keys(CASES).join(',') },
    unmeasured: { type: 'boolean', default: false },
    fresh: { type: 'boolean', default: false },
  },
})

const askedCases = () => {
  const cases = asks.cases.split(',')
  const unknown = cases.filter((name) => !(name in CASES))
  if (unknown.length > 0)
    throw new Error(
      `no case ${unknown.join(', ')}: there are ${Object.keys(CASES).join(', ')}`,
    )
  return cases
}

/** `opened`, and each again with nobody listening when that is asked. */
const versionsOf = (opened: readonly Version[]) =>
  asks.unmeasured
    ? opened.flatMap((version) => [
        version,
        { ...version, name: `${version.name}, unmeasured`, listens: false },
      ])
    : opened

/** Measures `cases` over `films` made-up films, and says the times. */
async function measureOver(films: number, cases: readonly string[]) {
  const opened: Version[] = []
  try {
    await inTurn(asks.engine, async (checkout) => {
      opened.push(await openVersion(resolve(checkout), films, asks.fresh))
    })
    const versions = versionsOf(opened)
    const samples = await measure(versions, cases, Number(asks.rounds))
    console.log(
      `\n### The fixture and ${films} made-up films\n\n${report(versions, samples, cases)}`,
    )
  } finally {
    await inTurn(opened, async ({ engine, folder }) => {
      await engine.dispose()
      rmSync(folder, { recursive: true, force: true })
    })
  }
}

async function main() {
  const cases = askedCases()
  globalThis.fetch = madeUpNetwork
  console.log(
    `Node ${process.version}, ${cpus().length} × ${cpus()[0]?.model}, ${Math.round(totalmem() / 2 ** 30)} GB, ${process.platform}; the network answers in ${NETWORK_MS} ms.`,
  )
  await inTurn(asks.films.split(',').map(Number), (films) =>
    measureOver(films, cases),
  )
}

if (import.meta.main) await main()
