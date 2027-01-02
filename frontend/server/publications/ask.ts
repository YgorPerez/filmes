// Asks Nyaa and AnimeTosho when the releases of an ambiguous episode came out
// (#6362), by their public feeds and with no key. Nobody waits for it: what
// comes serves the files an addon lists later and the next play.
//
// Nyaa's robots.txt asks for 5 seconds between requests and closes only
// `/download`. AnimeTosho offers its feeds as an API. A request carries the
// name of the show and the number of the episode, and nothing else.
import { AnswerError, outsideFailed, successful } from '../outside-failure'
import { headerBytes } from '../public-fetch'
import { LONGEST_TITLE } from './group'
import {
  answeredAt,
  keepReleases,
  SOURCES,
  type PublicationSource,
  type PublishedRelease,
} from './store'

const AGENT = 'Mozilla/5.0 (compatible; release-dates/1.0)'
const TIMEOUT_MS = 20_000
/** Ten times the largest answer seen, of 75 releases. */
const MAX_BYTES = 2 * 1024 * 1024
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
/** How long a source is left alone after a failure, twice as long at each one
 * in a row, up to `LONGEST_REST`. */
const REST = 15 * MINUTE
const LONGEST_REST = DAY
/** An absent release is asked for again: soon while the week of the episode is
 * open, and once a day afterwards, when only a late source adds one. */
const AGAIN = 60 * MINUTE
const AGAIN_LATER = DAY
/** The week the rule accepts, and a day for the sources to list its end. */
const WEEK_OPEN = 9 * DAY

const UNITS = ['Bytes', 'KiB', 'MiB', 'GiB', 'TiB']

function bytesOf(text = '') {
  const [amount, unit = ''] = text.split(' ')
  const power = UNITS.indexOf(unit)
  return power < 0 ? null : count(Number(amount) * 1024 ** power)
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}
const plain = (text: string) =>
  text.replace(/&(?:#(\d+)|(\w+));/g, (found, code?: string, name?: string) =>
    code ? String.fromCodePoint(Number(code)) : (ENTITIES[name!] ?? found),
  )

function nyaaReleases(feed: string): PublishedRelease[] {
  if (!feed.includes('<rss')) throw new AnswerError('malformed')
  return feed
    .split('<item>')
    .slice(1)
    .flatMap((item) => {
      const field = (name: string) =>
        new RegExp(`<${name}>([^<]*)</${name}>`).exec(item)?.[1]
      const title = field('title')
      const hash = field('nyaa:infoHash')
      const published = Date.parse(field('pubDate') ?? '')
      if (!title || !hash || !published) return []
      const size = bytesOf(field('nyaa:size'))
      return [
        {
          source: 'nyaa' as const,
          hash: hash.toLowerCase(),
          title: plain(title),
          published,
          size,
          files: null,
        },
      ]
    })
}

const count = (value: unknown) =>
  typeof value === 'number' && value > 0 && value < Number.MAX_SAFE_INTEGER
    ? Math.round(value)
    : null

/** What the store takes: one row that is not so is left out alone. */
const isSound = ({ hash, title, published }: PublishedRelease) =>
  /^[\da-f]{40}$/.test(hash) &&
  title.length <= LONGEST_TITLE &&
  Number.isSafeInteger(published)

/** The text of a whole answer. A redirect is no success: neither source has
 * one, and it would lead elsewhere. */
async function textOf(reply: Response) {
  const bytes = await headerBytes(successful(reply), MAX_BYTES + 1)
  if (!bytes || bytes.length > MAX_BYTES) throw new AnswerError('malformed')
  return new TextDecoder().decode(bytes)
}

function toshoReleases(body: string): PublishedRelease[] {
  const rows: unknown = JSON.parse(body)
  if (!Array.isArray(rows)) throw new AnswerError('malformed')
  return (rows as (Record<string, unknown> | null)[]).flatMap((row) => {
    const {
      info_hash: hash,
      title,
      timestamp,
      total_size,
      num_files,
    } = row ?? {}
    const seconds = count(timestamp)
    if (typeof hash !== 'string' || typeof title !== 'string' || !seconds)
      return []
    return [
      {
        source: 'animetosho' as const,
        hash: hash.toLowerCase(),
        title,
        published: seconds * 1000,
        size: count(total_size),
        files: count(num_files),
      },
    ]
  })
}

type Place = {
  address: (words: string) => string
  read: (body: string) => PublishedRelease[]
  /** The least time between two requests. */
  gap: number
  /** How it finds an episode: AnimeTosho leaves short words out. */
  codes: (season: number, episode: number) => string[]
}

const two = (number: number) => String(number).padStart(2, '0')
const coded = (season: number, episode: number) =>
  `s${two(season)}e${two(episode)}`

const PLACES: Record<PublicationSource, Place> = {
  nyaa: {
    address: (words) => 'https://nyaa.si/?page=rss&q=' + words,
    read: nyaaReleases,
    gap: 6000,
    codes: (season, episode) => [
      coded(season, episode),
      `s${season} ${two(episode)}`,
    ],
  },
  animetosho: {
    address: (words) => 'https://feed.animetosho.net/json?q=' + words,
    read: toshoReleases,
    gap: 6000,
    codes: (season, episode) => [coded(season, episode)],
  },
}

type Line = {
  /** One request at a time: the last one of the source, and its gap. */
  tail: Promise<void>
  waiting: Set<string>
  restsUntil: number
  failures: number
}
const fresh = (): Line => ({
  tail: Promise.resolve(),
  waiting: new Set(),
  restsUntil: 0,
  failures: 0,
})
let lines = { nyaa: fresh(), animetosho: fresh() }

/** Forgets the pauses and what waits: for tests. */
export function forgetPublicationRequests() {
  lines = { nyaa: fresh(), animetosho: fresh() }
}

/** The seconds a refusal asks for. A date, or nothing, leaves our own rest. */
const askedRest = (reply: Response) =>
  Math.min((Number(reply.headers.get('retry-after')) || 0) * 1000, 7 * DAY)

function rest(line: Line, asked = 0) {
  const ours = Math.min(REST * 2 ** line.failures++, LONGEST_REST)
  line.restsUntil = Date.now() + Math.max(ours, asked)
}

async function request(source: PublicationSource, words: string, line: Line) {
  const { address, read } = PLACES[source]
  let asked = 0
  try {
    const reply = await fetch(address(encodeURIComponent(words)), {
      headers: { 'User-Agent': AGENT },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    asked = askedRest(reply)
    const releases = read(await textOf(reply)).filter(isSound)
    // The store says in the log why it kept nothing.
    if (keepReleases(source + ' ' + words, releases)) line.failures = 0
    else rest(line)
  } catch (error) {
    outsideFailed(source, 'publications', error)
    rest(line, asked)
  }
}

const pause = (ms: number) =>
  new Promise<void>((resolve) => void setTimeout(resolve, ms).unref())

function enqueue(source: PublicationSource, words: string) {
  const line = lines[source]
  if (line.waiting.has(words)) return
  line.waiting.add(words)
  line.tail = line.tail.then(async () => {
    // What still waits when the source refuses is asked by a later play.
    if (line.restsUntil <= Date.now()) {
      await request(source, words, line)
      await pause(PLACES[source].gap)
    }
    line.waiting.delete(words)
  })
}

/** Recorded answers are for tests: with them on, nothing goes out. */
const isOff = (source: PublicationSource) =>
  Boolean(process.env.FILMES_GRAVACOES) ||
  (process.env.FILMES_PUBLICATIONS_OFF ?? '')
    .split(',')
    .some((name) => name.trim() === source)

/** Asks each source for the releases of the episode and of the one before it,
 * in provider numbering, unless it answered lately. Returns at once. */
export function askPublications(
  show: string,
  season: number,
  episode: number,
  /** When the episode aired, in milliseconds since 1970. */
  aired: number,
) {
  const age = Date.now() - aired
  if (age < -DAY) return
  const again = age < WEEK_OPEN ? AGAIN : AGAIN_LATER
  for (const source of SOURCES) {
    if (isOff(source)) continue
    for (const number of [episode, episode - 1])
      for (const code of PLACES[source].codes(season, number)) {
        const words = show + ' ' + code
        const last = answeredAt(source + ' ' + words)
        if (Date.now() - last >= again) enqueue(source, words)
      }
  }
}
