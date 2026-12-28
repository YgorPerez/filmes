// `pnpm model-tags`: the batch of the Tags do modelo (#390, ADR 0009) on
// the Owner's PC. No model runs here and no API key reaches a model: the
// tags come from Claude Code subagents that read the plots with the rubric
// in `model-tags-rubric.md` (ADR 0009), between the two steps of this
// script.
//
//   pnpm model-tags prepare --out <folder> [--skip <file>] [--chunk 60] [--retry-missing] [--kind film|show]
//   pnpm model-tags merge --out <folder>
//
// `prepare` lists the Candidates of the built database (read-only) with no
// genome row and not yet in `config/model-tags.jsonl`, fetches each one's
// English Wikipedia plot (through the Wikidata sitelink, one request at a
// time, `WAIT_MS` apart: Wikimedia limits clients hard) and, without one,
// its TMDB overview from the on-demand sources' cache, or from TMDB with
// `FILMES_TMDB_CHAVE` (never printed). It writes `<out>/inputs.jsonl`
// (resumable), the blind chunks `<out>/in/chunkNNN.json` and the rubric
// `<out>/rubric.md`. A subagent tags each chunk into `<out>/out/chunkNNN.jsonl`.
//
// `merge` checks each chunk's output against the rubric's strict format and
// adds the films to `config/model-tags.jsonl`, with the films that had no
// text (no tags; `--retry-missing` tries them again). Then
// `pnpm catalog:update` pins it, and `pnpm db:publish --build` loads it.
//
// `--skip` names a file of IMDb ids to leave out (one per line): films a
// genome not yet in the database will cover. `--kind` keeps only films or
// only Séries de TV (#511): a show is tagged like a film without a genome,
// from the English Wikipedia article of the show or its TMDB tv overview.

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import {
  formatModelTags,
  makeEngine,
  MODEL_TAGS_RUBRIC,
  MODEL_TAGS_SOURCE,
  modelTagsPlan,
  parseModelTags,
  type ModelTagsInput,
  type ModelTagsRecord,
} from '@filmes/engine'
import { REPO } from './db-build.ts'

const USAGE =
  'Usage: pnpm model-tags prepare --out <folder> [--skip <file>] [--chunk <n>] [--retry-missing] [--kind film|show]\n       pnpm model-tags merge --out <folder>'

const WIKIDATA_API = 'https://www.wikidata.org/w/api.php'
const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php'
const TMDB_API = 'https://api.themoviedb.org/3'
const AGENT = 'filmes/0.1 (https://github.com/YgorPerez/filmes)'
/** Titles or items per MediaWiki request: its limit without the bot right. */
const BATCH = 50
/** Between two Wikimedia requests, and the least wait after a 429. */
const WAIT_MS = 3000
const BACKOFF_MS = 60_000
const TRIES = 6
/** A plot shorter than this says too little about the tone. */
const MIN_PLOT = 200
/** The values of `--kind`; none tags both. */
const KINDS = new Set<string | undefined>(['film', 'show', undefined])
/** The least and most confidence a subagent may write (rubric). */
const MIN_CONFIDENCE = 0.15

/** One film to tag, as a chunk gives it to a subagent. */
export interface Item {
  readonly imdb_id: string
  readonly title: string
  readonly year: number | null
  readonly imdb_genres: ReadonlyArray<string>
  readonly input: ModelTagsInput
  readonly text: string
}

/** One line of `inputs.jsonl`: an item, or a film with no text. */
export type Input =
  | Item
  | (Omit<Item, 'input' | 'text'> & { readonly input: null })

/** A film whose text `fetchInputs` looks for. */
export interface Film {
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly genres: ReadonlyArray<string>
  readonly qid: string | undefined
}

export interface Context {
  readonly fetch: typeof globalThis.fetch
  readonly wait: (ms: number) => Promise<void>
  readonly log: (text: string) => void
  readonly tmdbKey: string | undefined
}

// Wikitext to plain text.

const HEADING = /^(={2,6})\s*(.*?)\s*\1\s*$/gm
const PLOT =
  /^(plot|plot summary|synopsis|plot synopsis|story|storyline|premise|summary|narrative)$/i

/** Plain text from wikitext: no comments, references, templates, files,
 * tables or markup; a link reads as its label. */
const plainText = (wikitext: string): string => {
  let text = wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
  for (let before = ''; before !== text;) {
    before = text
    text = text.replace(/\{\{[^{}]*\}\}/g, '').replace(/\{\|[^{}]*?\|\}/g, '')
  }
  for (let before = ''; before !== text;) {
    before = text
    text = text.replace(
      /\[\[(?:file|image):[^[\]]*(?:\[\[[^[\]]*\]\][^[\]]*)*\]\]/gi,
      '',
    )
  }
  return text
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/[^\s\]]+\s*([^\]]*)\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(HEADING, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join('\n')
}

/** The article's plot section as plain text, or `undefined` without one
 * long enough. */
export const plotOf = (wikitext: string): string | undefined => {
  const headings = [...wikitext.matchAll(HEADING)]
  for (const [index, heading] of headings.entries()) {
    if (heading[1]!.length !== 2 || !PLOT.test(heading[2]!)) continue
    const end =
      headings.slice(index + 1).find((h) => h[1]!.length <= 2)?.index ??
      wikitext.length
    const body = plainText(
      wikitext.slice(heading.index + heading[0].length, end),
    )
    return body.length > MIN_PLOT ? body : undefined
  }
  return undefined
}

// The network.

/** A JSON answer, tried again on a 429 or a gateway error, after the
 * `Retry-After` or `BACKOFF_MS`, whichever is longer. */
const getJson = async (
  context: Context,
  url: string,
  params: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<unknown> => {
  const address = `${url}?${new URLSearchParams(params).toString()}`
  for (let attempt = 1; ; attempt++) {
    const response = await context.fetch(address, {
      headers: { 'User-Agent': AGENT, ...headers },
    })
    if (response.ok) return response.json()
    if (attempt >= TRIES || ![429, 502, 503, 504].includes(response.status))
      throw new Error(`HTTP ${response.status} from ${url}`)
    const after = Number(response.headers.get('Retry-After') ?? 0) * 1000
    context.log(`HTTP ${response.status}; waiting`)
    await context.wait(Math.max(BACKOFF_MS, after) * attempt)
  }
}

/** QID → English Wikipedia title, for the QIDs not in `known`. */
const fetchSitelinks = async (
  context: Context,
  qids: ReadonlyArray<string>,
  known: Map<string, string | null>,
  save: () => void,
): Promise<void> => {
  const missing = qids.filter((qid) => !known.has(qid))
  for (let at = 0; at < missing.length; at += BATCH) {
    const batch = missing.slice(at, at + BATCH)
    const answer = (await getJson(context, WIKIDATA_API, {
      action: 'wbgetentities',
      ids: batch.join('|'),
      props: 'sitelinks',
      sitefilter: 'enwiki',
      format: 'json',
    })) as {
      entities?: Record<string, { sitelinks?: { enwiki?: { title?: string } } }>
    }
    for (const qid of batch)
      known.set(qid, answer.entities?.[qid]?.sitelinks?.enwiki?.title ?? null)
    save()
    context.log(
      `sitelinks ${Math.min(at + BATCH, missing.length)}/${missing.length}`,
    )
    await context.wait(WAIT_MS)
  }
}

interface RevisionsAnswer {
  readonly query?: {
    readonly normalized?: ReadonlyArray<{ from: string; to: string }>
    readonly redirects?: ReadonlyArray<{ from: string; to: string }>
    readonly pages?: ReadonlyArray<{
      title: string
      missing?: boolean
      revisions?: ReadonlyArray<{ slots?: { main?: { content?: string } } }>
    }>
  }
}

/** Title → the article's wikitext, for a batch of titles; a title the
 * answer left without content (too large an answer) is absent. */
const fetchWikitext = async (
  context: Context,
  titles: ReadonlyArray<string>,
): Promise<Map<string, string | null>> => {
  const answer = (await getJson(context, WIKIPEDIA_API, {
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    titles: titles.join('|'),
    redirects: '1',
    format: 'json',
    formatversion: '2',
  })) as RevisionsAnswer
  const query = answer.query ?? {}
  const renamed = new Map<string, string>()
  for (const { from, to } of [
    ...(query.normalized ?? []),
    ...(query.redirects ?? []),
  ])
    renamed.set(from, to)
  const final = (title: string): string => {
    let current = title
    for (let hops = 0; hops < 3 && renamed.has(current); hops++)
      current = renamed.get(current)!
    return current
  }
  const pages = new Map((query.pages ?? []).map((page) => [page.title, page]))
  const out = new Map<string, string | null>()
  for (const title of titles) {
    const page = pages.get(final(title))
    if (page === undefined) continue
    if (page.missing) out.set(title, null)
    else {
      const content = page.revisions?.[0]?.slots?.main?.content
      if (content !== undefined) out.set(title, content)
    }
  }
  return out
}

interface TmdbFind {
  readonly movie_results?: ReadonlyArray<{ overview?: string }>
  readonly tv_results?: ReadonlyArray<{ overview?: string }>
}

/** The overview of what a /find answered: a film's, else a show's. */
const overviewOf = (answer: TmdbFind): string | undefined =>
  (answer.movie_results?.[0] ?? answer.tv_results?.[0])?.overview || undefined

/** The title's TMDB overview: the pt-BR one the app cached, else from TMDB
 * when a key is set. */
const tmdbOverview = async (
  context: Context,
  cache: DatabaseSync | undefined,
  id: string,
): Promise<string | undefined> => {
  const cached = cache
    ?.prepare(
      "SELECT corpo FROM respostas WHERE fonte = 'tmdb' AND chave IN (?, ?) ORDER BY chave DESC",
    )
    .all(`find-${id}-pt-BR`, `find-${id}`)
  for (const row of cached ?? []) {
    const found = overviewOf(JSON.parse(String(row['corpo'])) as TmdbFind)
    if (found !== undefined) return found
  }
  if (context.tmdbKey === undefined) return undefined
  const key = context.tmdbKey
  const bearer = key.length > 40
  const answer = (await getJson(
    context,
    `${TMDB_API}/find/${id}`,
    {
      external_source: 'imdb_id',
      language: 'en-US',
      ...(bearer ? {} : { api_key: key }),
    },
    bearer ? { Authorization: `Bearer ${key}` } : {},
  )) as TmdbFind
  return overviewOf(answer)
}

// The database.

export const readLines = (file: string): ReadonlyArray<string> =>
  existsSync(file)
    ? readFileSync(file, 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')
    : []

/** The dump in the config folder; none yet is an empty one. */
const readDump = (config: string): ReadonlyArray<ModelTagsRecord> => {
  const file = join(config, MODEL_TAGS_SOURCE)
  return existsSync(file) ? parseModelTags(readFileSync(file, 'utf8')) : []
}

/** Which titles a batch tags: films, Séries de TV or both. */
type Kind = 'film' | 'show' | undefined

/** The Candidates with no genome row, minus `leave`, in id order. */
const filmsToTag = (
  database: string,
  minVotes: number,
  minRating: number,
  leave: ReadonlySet<string>,
  kind: Kind,
): ReadonlyArray<Film> => {
  const db = new DatabaseSync(database, { readOnly: true })
  try {
    const genres = db.prepare(
      'SELECT genero FROM generos_imdb WHERE filme_id = ? ORDER BY ordem',
    )
    const qid = db.prepare(
      "SELECT item FROM metadados_wikidata WHERE propriedade = 'P345' AND valor = ? ORDER BY item LIMIT 1",
    )
    return db
      .prepare(
        `SELECT id, titulo, ano FROM filmes f
         WHERE votos >= ? AND (nota_imdb IS NULL OR nota_imdb >= ?)
           AND NOT EXISTS (SELECT 1 FROM genoma g WHERE g.filme_id = f.id)
           AND kind = coalesce(?, kind)
         ORDER BY id`,
      )
      .all(minVotes, minRating, kind ?? null)
      .filter((row) => !leave.has(String(row['id'])))
      .map((row) => {
        const id = String(row['id'])
        const item = qid.get(id)?.['item']
        return {
          id,
          title: String(row['titulo']),
          year: row['ano'] === null ? null : Number(row['ano']),
          genres: genres.all(id).map((g) => String(g['genero'])),
          qid: item === undefined ? undefined : String(item),
        }
      })
  } finally {
    db.close()
  }
}

/** The rubric with the config's vocabulary. */
const rubricText = (vocabulary: ReadonlyArray<string>): string =>
  readFileSync(join(import.meta.dirname, 'model-tags-rubric.md'), 'utf8')
    .replace('{{count}}', String(vocabulary.length))
    .replace('{{vocabulary}}', vocabulary.join(', '))

/** Fetches the text of each film not yet in `<out>/inputs.jsonl`: the
 * English Wikipedia plot, else the TMDB overview. The plot embeddings
 * (`embeddings.ts`, #1412) read the same texts. */
export const fetchInputs = async (
  context: Context,
  out: string,
  films: ReadonlyArray<Film>,
  cache: DatabaseSync | undefined,
): Promise<void> => {
  const inputsFile = join(out, 'inputs.jsonl')
  const done = new Set(
    readLines(inputsFile).map((line) => (JSON.parse(line) as Input).imdb_id),
  )
  const pending = films.filter((film) => !done.has(film.id))
  const sitelinksFile = join(out, 'sitelinks.json')
  const sitelinks = new Map<string, string | null>(
    existsSync(sitelinksFile)
      ? Object.entries(
          JSON.parse(readFileSync(sitelinksFile, 'utf8')) as Record<
            string,
            string | null
          >,
        )
      : [],
  )
  await fetchSitelinks(
    context,
    pending.flatMap((film) => (film.qid === undefined ? [] : [film.qid])),
    sitelinks,
    () =>
      writeFileSync(
        sitelinksFile,
        JSON.stringify(Object.fromEntries(sitelinks)),
      ),
  )
  const titleOf = (film: Film) =>
    film.qid === undefined ? undefined : (sitelinks.get(film.qid) ?? undefined)
  const write = async (film: Film, wikitext: string | null | undefined) => {
    const base = {
      imdb_id: film.id,
      title: film.title,
      year: film.year,
      imdb_genres: film.genres,
    }
    const plot = wikitext ? plotOf(wikitext) : undefined
    const overview =
      plot === undefined
        ? await tmdbOverview(context, cache, film.id)
        : undefined
    const line: Input =
      plot !== undefined
        ? { ...base, input: 'wikipedia_plot', text: plot }
        : overview !== undefined
          ? { ...base, input: 'tmdb_overview', text: overview }
          : { ...base, input: null }
    appendFileSync(inputsFile, `${JSON.stringify(line)}\n`)
  }
  for (const film of pending)
    if (titleOf(film) === undefined) await write(film, null)
  const withTitle = pending.filter((film) => titleOf(film) !== undefined)
  for (let at = 0; at < withTitle.length; at += BATCH) {
    let batch = withTitle.slice(at, at + BATCH)
    // An answer too large comes back without some contents: those go again,
    // in the next request.
    for (let round = 0; batch.length > 0 && round < 3; round++) {
      const texts = await fetchWikitext(
        context,
        batch.map((film) => titleOf(film)!),
      )
      await context.wait(WAIT_MS)
      const left: Film[] = []
      for (const film of batch) {
        const title = titleOf(film)!
        if (texts.has(title)) await write(film, texts.get(title))
        else left.push(film)
      }
      batch = left
    }
    for (const film of batch) await write(film, null)
    context.log(
      `plots ${Math.min(at + BATCH, withTitle.length)}/${withTitle.length}`,
    )
  }
}

/** Splits `<out>/inputs.jsonl`'s items into blind chunks of `size`. */
const writeChunks = (out: string, size: number): number => {
  const items = readLines(join(out, 'inputs.jsonl'))
    .map((line) => JSON.parse(line) as Input)
    .filter((input): input is Item => input.input !== null)
  mkdirSync(join(out, 'in'), { recursive: true })
  mkdirSync(join(out, 'out'), { recursive: true })
  let chunks = 0
  for (let at = 0; at < items.length; at += size) {
    chunks++
    writeFileSync(
      join(out, 'in', `chunk${String(chunks).padStart(3, '0')}.json`),
      `${JSON.stringify(items.slice(at, at + size), null, 1)}\n`,
    )
  }
  return chunks
}

interface Prepared {
  readonly films: number
  readonly withText: number
  readonly chunks: number
}

const prepare = async (
  context: Context,
  options: {
    readonly out: string
    readonly config: string
    readonly database: string
    readonly cache: string | undefined
    readonly vocabulary: ReadonlyArray<string>
    readonly minVotes: number
    readonly minRating: number
    readonly skip: ReadonlySet<string>
    readonly chunk: number
    readonly retryMissing: boolean
    readonly kind: Kind
  },
): Promise<Prepared> => {
  const dump = readDump(options.config)
  const leave = new Set([
    ...options.skip,
    ...dump
      .filter((record) => !(options.retryMissing && record.input === null))
      .map((record) => record.imdbId),
  ])
  const films = filmsToTag(
    options.database,
    options.minVotes,
    options.minRating,
    leave,
    options.kind,
  )
  mkdirSync(options.out, { recursive: true })
  writeFileSync(join(options.out, 'rubric.md'), rubricText(options.vocabulary))
  const cache =
    options.cache !== undefined && existsSync(options.cache)
      ? new DatabaseSync(options.cache, { readOnly: true })
      : undefined
  try {
    await fetchInputs(context, options.out, films, cache)
  } finally {
    cache?.close()
  }
  const chunks = writeChunks(options.out, options.chunk)
  const withText = readLines(join(options.out, 'inputs.jsonl')).filter(
    (line) => (JSON.parse(line) as Input).input !== null,
  ).length
  return { films: films.length, withText, chunks }
}

// Merging the subagents' output.

/** The problems of one chunk's output, against its input and the rubric's
 * strict format; none means it can be merged. */
const chunkProblems = (
  items: ReadonlyArray<Item>,
  lines: ReadonlyArray<string>,
  vocabulary: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const known = new Set(vocabulary)
  const problems: string[] = []
  if (lines.length !== items.length)
    problems.push(`${lines.length} linhas para ${items.length} filmes`)
  for (const [index, item] of items.entries()) {
    const line = lines[index]
    if (line === undefined) break
    const where = `linha ${index + 1}`
    let record: Record<string, unknown>
    try {
      record = JSON.parse(line) as Record<string, unknown>
    } catch {
      problems.push(`${where}: não é JSON`)
      continue
    }
    const keys = Object.keys(record).sort().join(',')
    if (keys !== 'imdb_id,input,rubric,tags')
      problems.push(`${where}: chaves ${keys}`)
    if (record['imdb_id'] !== item.imdb_id || record['input'] !== item.input)
      problems.push(`${where}: imdb_id ou input diferente da entrada`)
    if (record['rubric'] !== MODEL_TAGS_RUBRIC)
      problems.push(`${where}: rubric`)
    const tags = record['tags']
    if (typeof tags !== 'object' || tags === null || Array.isArray(tags)) {
      problems.push(`${where}: tags`)
      continue
    }
    for (const [tag, value] of Object.entries(tags)) {
      if (!known.has(tag))
        problems.push(
          `${where}: tag fora do vocabulário ${JSON.stringify(tag)}`,
        )
      if (typeof value !== 'number' || value < MIN_CONFIDENCE || value > 1)
        problems.push(`${where}: confiança inválida ${tag}=${String(value)}`)
    }
  }
  return problems
}

interface Merged {
  readonly added: number
  readonly withoutText: number
  readonly total: number
  readonly invalid: Readonly<Record<string, ReadonlyArray<string>>>
  readonly missing: ReadonlyArray<string>
}

/** Adds the checked chunks and the films with no text to the dump. */
const merge = (options: {
  readonly out: string
  readonly config: string
  readonly vocabulary: ReadonlyArray<string>
  readonly today: string
}): Merged => {
  const records = new Map(
    readDump(options.config).map((record) => [record.imdbId, record]),
  )
  const invalid: Record<string, ReadonlyArray<string>> = {}
  const missing: string[] = []
  let added = 0
  const inFolder = join(options.out, 'in')
  const chunks = existsSync(inFolder)
    ? readdirSync(inFolder)
        .filter((name) => name.endsWith('.json'))
        .sort()
    : []
  for (const name of chunks) {
    const output = join(options.out, 'out', name.replace(/\.json$/, '.jsonl'))
    if (!existsSync(output)) {
      missing.push(name)
      continue
    }
    const items = JSON.parse(
      readFileSync(join(inFolder, name), 'utf8'),
    ) as ReadonlyArray<Item>
    const lines = readLines(output)
    const problems = chunkProblems(items, lines, options.vocabulary)
    if (problems.length > 0) {
      invalid[name] = problems.slice(0, 20)
      continue
    }
    for (const line of lines) {
      const record = JSON.parse(line) as {
        imdb_id: string
        input: ModelTagsInput
        tags: Record<string, number>
      }
      records.set(record.imdb_id, {
        imdbId: record.imdb_id,
        input: record.input,
        rubric: MODEL_TAGS_RUBRIC,
        date: options.today,
        tags: Object.fromEntries(
          options.vocabulary
            .filter((tag) => tag in record.tags)
            .map((tag) => [tag, record.tags[tag]!]),
        ),
      })
      added++
    }
  }
  let withoutText = 0
  for (const line of readLines(join(options.out, 'inputs.jsonl'))) {
    const input = JSON.parse(line) as Input
    if (input.input !== null || records.get(input.imdb_id)?.input) continue
    records.set(input.imdb_id, {
      imdbId: input.imdb_id,
      input: null,
      rubric: MODEL_TAGS_RUBRIC,
      date: options.today,
      tags: {},
    })
    withoutText++
  }
  writeFileSync(
    join(options.config, MODEL_TAGS_SOURCE),
    formatModelTags([...records.values()]),
  )
  return { added, withoutText, total: records.size, invalid, missing }
}

// The command line.

/** Runs the command `argv` names; returns the exit code. */
export async function runModelTags({
  argv,
  env,
  print,
  context,
}: {
  argv: readonly string[]
  env: Record<string, string | undefined>
  print: (text: string) => void
  context: Omit<Context, 'tmdbKey'>
}): Promise<number> {
  let command: string | undefined
  let values: {
    out?: string
    config?: string
    skip?: string
    chunk?: string
    'retry-missing'?: boolean
    kind?: string
  }
  try {
    const parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        out: { type: 'string' },
        config: { type: 'string' },
        skip: { type: 'string' },
        chunk: { type: 'string' },
        'retry-missing': { type: 'boolean' },
        kind: { type: 'string' },
      },
    })
    command = parsed.positionals[0]
    values = parsed.values
  } catch {
    command = undefined
    values = {}
  }
  const chunk = Number(values.chunk ?? 60)
  if (
    (command !== 'prepare' && command !== 'merge') ||
    values.out === undefined ||
    !Number.isInteger(chunk) ||
    chunk < 1 ||
    !KINDS.has(values.kind)
  ) {
    print(USAGE)
    return 2
  }
  const config = resolve(values.config ?? join(REPO, 'config'))
  const engine = makeEngine({ ...env, FILMES_CONFIG: config })
  try {
    const outcome = await engine.run(modelTagsPlan)
    if (outcome.exitCode !== 0) {
      print(JSON.stringify(outcome.output))
      return outcome.exitCode
    }
    const plan = outcome.output
    const out = resolve(values.out)
    if (command === 'merge') {
      const merged = merge({
        out,
        config,
        vocabulary: plan.vocabulary,
        today: plan.today,
      })
      print(JSON.stringify(merged))
      return Object.keys(merged.invalid).length > 0 ? 1 : 0
    }
    if (plan.database === undefined) {
      print('Usage: set FILMES_BANCO or [paths] database in local.toml')
      return 2
    }
    const prepared = await prepare(
      { ...context, tmdbKey: env['FILMES_TMDB_CHAVE'] || undefined },
      {
        out,
        config,
        database: plan.database,
        cache: plan.cache,
        vocabulary: plan.vocabulary,
        minVotes: plan.minVotes,
        minRating: plan.minRating,
        skip: new Set(values.skip === undefined ? [] : readLines(values.skip)),
        chunk,
        retryMissing: values['retry-missing'] ?? false,
        kind: values.kind as Kind,
      },
    )
    print(JSON.stringify(prepared))
    return 0
  } finally {
    await engine.dispose()
  }
}

if (import.meta.main)
  process.exitCode = await runModelTags({
    argv: process.argv.slice(2),
    env: process.env,
    print: (text) => process.stdout.write(`${text}\n`),
    context: {
      fetch: globalThis.fetch,
      wait: (ms) => sleep(ms),
      log: (text) => process.stderr.write(`${text}\n`),
    },
  })
