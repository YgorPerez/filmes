// Whether two versions of the engine open the same Sessões (#4544, spec #4540), whatever was prepared. It takes about
// four minutes over the 20,000 made-up films, and ends with an error when one answer differs.
//
//   node frontend/scripts/opening-parity.ts --engine <checkout> --engine . [--films 0,20000]
//
// Each run asks the same requests in the same order over its own copy of the same data (`opening-data.ts`): each version
// with nothing prepared, with each list prepared before its open, and with the open asked while it is prepared. All are
// compared with the first: the whole answer of each open and redo, which has the films, their order, the Aposta, the
// Evidência and the warnings; some film pages; and each Session as it was kept, where the voting deck is. Only the random
// link code and the times of the clock are left out. The sources answer from a table here, and then not at all.
//
// Runs on plain `node`, which reads TypeScript by itself.

import { createHash } from 'node:crypto'
import { rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate as turn } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import type { RecommendSessionRequest } from '@filmes/engine'
import { inTurn, openVersion, valueOf, type Version } from './opening-data.ts'

const OWNER = { owner: 'bruno' }

// The data and the sources

/** Gives the made-up films what the generator leaves out: Anime, Séries and
 * Vetos. Gives the films people know, and who directed most of them. */
function addKinds(folder: string) {
  const db = new DatabaseSync(join(folder, 'filmes.sqlite'))
  const films = db
    .prepare(
      "SELECT id FROM filmes WHERE kind = 'film' AND votos >= 1000 ORDER BY id",
    )
    .all()
    .map(({ id }) => String(id))
  const each = (step: number, most: number, sql: string) => {
    const change = db.prepare(sql)
    films
      .filter((_, i) => i % step === 0)
      .slice(0, most)
      .forEach((id) => change.run(id))
  }
  const mostOf = (predicate: string) =>
    db
      .prepare(
        'SELECT entidade_id AS id FROM arestas WHERE predicado = ? GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1',
      )
      .get(predicate)?.id
  db.exec('BEGIN')
  each(7, 400, "INSERT OR IGNORE INTO generos_imdb VALUES (?, 9, 'Animation')")
  each(7, 400, "INSERT OR REPLACE INTO main_countries VALUES (?, 'Q17')")
  each(11, 300, "UPDATE filmes SET kind = 'show' WHERE id = ?")
  const vetoes = [
    ['rosa', mostOf('diretor')],
    ['teo', mostOf('tema')],
    ['rosa', films[3]],
  ] as const
  const veto = db.prepare(
    "INSERT INTO vetos VALUES (?, ?, ?, 'r', 'nunca vê', '2026-01-01')",
  )
  vetoes.forEach(([person, target], i) => {
    if (target) veto.run(`vetos:${i}`, person, target)
  })
  db.exec('COMMIT')
  db.close()
  return { films, name: String(vetoes[0][1]) }
}

const sources = { answer: true }

/** Each film has a Metascore of its own; nothing else is known of any. */
globalThis.fetch = async (input) => {
  if (!sources.answer) throw new TypeError('fetch failed')
  const url = input instanceof Request ? input.url : String(new URL(input))
  if (!url.startsWith('https://www.omdbapi.com/'))
    return Response.json({ movie_results: [], tv_results: [], items: [] })
  const [first = 0] = createHash('sha1').update(url).digest()
  return Response.json({ Response: 'True', Metascore: `${20 + (first % 80)}` })
}

/** Forgets what the sources answered, and has them answer or not. */
function setSources(folder: string, answer: boolean) {
  sources.answer = answer
  const db = new DatabaseSync(join(folder, 'sources.sqlite'))
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'respostas'").get())
    db.exec('DELETE FROM respostas')
  db.close()
}

// The requests

const requestsOf = ({
  films,
  name,
}: ReturnType<typeof addKinds>): Readonly<
  Record<string, RecommendSessionRequest>
> => {
  const two = { attendees: ['bruno', 'iara'] }
  const similar = films.slice(20, 22)
  return {
    two,
    one: { attendees: ['bruno'] },
    'four, with Vetos': { attendees: ['bruno', 'iara', 'teo', 'rosa'] },
    five: { attendees: ['bruno', 'iara', 'teo', 'rosa', 'quim'] },
    'no Notas': { attendees: ['quim'] },
    'sixty films': { ...two, count: 60 },
    'two hundred films': { attendees: ['iara'], count: 200 },
    Série: { ...two, kind: 'show' },
    'Série, Clima': {
      attendees: ['bruno', 'teo'],
      kind: 'show',
      moods: ['pra rir'],
    },
    Anime: { ...two, anime: true },
    Casa: { attendees: [], household: 'casa-do-bruno' },
    child: { ...two, child: 7 },
    'child, Série': { attendees: ['bruno'], child: 12, kind: 'show' },
    Clima: { ...two, moods: ['leve'] },
    'three Climas': { ...two, moods: ['leve', 'pra rir', 'tenso'] },
    'heavy Climas': { attendees: ['iara'], moods: ['sombrio', 'romântico'] },
    known: { ...two, moods: ['conhecido'] },
    unknown: { ...two, moods: ['desconhecido', 'leve'] },
    years: { ...two, since: 1990, until: 1999 },
    'too few left': { ...two, since: 2025, maxDuration: 85, minRating: 8.5 },
    'relaxed for Parecido': {
      ...two,
      since: 2026,
      maxDuration: 90,
      minRating: 8,
      similar: similar.slice(0, 1),
    },
    Parecido: { ...two, similar },
    'without sad, slow, violent': {
      ...two,
      noSad: true,
      noSlow: true,
      noViolence: true,
    },
    'without and only Climas': {
      ...two,
      noMoods: ['assustador'],
      onlyMoods: ['leve'],
    },
    'list filters': {
      ...two,
      filters: { include: { genres: ['Drama'] }, exclude: { people: [name] } },
    },
    tags: { ...two, tags: ['funny', 'slow'], count: 20 },
    'only a tag': { attendees: ['teo'], onlyTags: ['feel-good'] },
    'seen ones too': { ...two, unseen: false },
    'only the Watchlist': { ...two, watchlistOnly: true },
    Painel: {
      ...two,
      moods: ['leve'],
      panel: {
        tone: 1,
        era: 5,
        request: 1,
        acclaim: 5,
        fairness: 1,
        discovery: 1,
        popularity: 5,
      },
    },
    'by one of them': { ...two, by: 'iara' },
    'by the average': { ...two, rule: 'average' },
    trigger: { ...two, triggers: ['a dog dies'] },
    language: { attendees: ['bruno'], language: 'pt' },
  }
}

/** Those asked again when no source answers. */
const WITHOUT_SOURCES = 'two,one,Clima,Casa,Anime,Série,trigger,child'.split(
  ',',
)
/** Those redone, with a film changed and with one kept. */
const REDONE = ['two', 'Clima', 'four, with Vetos', 'Série']

// The runs

/** When the list of an open is prepared. */
const WAYS = ['nothing prepared', 'prepared', 'being prepared'] as const

interface Answers {
  readonly name: string
  /** Each answer as text, by what was asked. */
  readonly said: Map<string, string>
  /** How many opens found their list ready, waited for it or computed it;
   * none from an engine before #4541. */
  readonly lists: Record<string, number>
}

const asText = (value: unknown) =>
  JSON.stringify(value)
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/gu, 'time')
    .replace(/join_code: '?\w+'?/gu, 'join_code')

type Films = readonly { readonly id: string }[]

/** What opens or redoes `request`, and counts how each list came. */
const sender =
  (
    { engine, module }: Version,
    { lists }: Answers,
    request: RecommendSessionRequest,
  ) =>
  (change: Partial<RecommendSessionRequest> = {}) =>
    engine.run(module.recommendSession({ ...request, ...change }), {
      ...OWNER,
      onOpening: ({ list }) => (lists[list] = (lists[list] ?? 0) + 1),
    })

/** Opens `request` as `way` says, and keeps what it gave under `name`. */
async function ask(
  version: Version,
  way: (typeof WAYS)[number],
  answers: Answers,
  name: string,
  request: RecommendSessionRequest,
) {
  const preparing =
    way !== 'nothing prepared' &&
    version.engine.run(version.module.prepareSession(request), OWNER)
  await (way === 'prepared' ? preparing : turn())
  const opened = await sender(version, answers, request)()
  await preparing
  answers.said.set(name, asText(opened))
  return valueOf(opened)
}

/** Redoes the Session `opened`, with its first film changed and then with
 * its second one kept. */
async function redo(
  version: Version,
  answers: Answers,
  name: string,
  request: RecommendSessionRequest,
  opened: { films: Films; session: { id: string } },
) {
  const send = sender(version, answers, request)
  const session = opened.session.id
  const [first, second] = opened.films.map(({ id }) => id)
  const swapped = await send({ session, swap: [first!] })
  answers.said.set(`${name}, swapped`, asText(swapped))
  const kept = await send({ session, keep: [second!], moods: ['tenso'] })
  answers.said.set(`${name}, kept`, asText(kept))
}

/** Some film pages, as each of two people sees them. */
async function readPages(
  { engine, module }: Version,
  { said }: Answers,
  films: readonly string[],
) {
  const some = films.filter((_, i) => i % Math.ceil(films.length / 20) === 0)
  await inTurn(
    some.flatMap((id) => ['bruno', 'iara'].map((viewer) => ({ id, viewer }))),
    async (page) => {
      const read = await engine.run(module.filmPage(page), {
        owner: page.viewer,
      })
      valueOf(read)
      said.set(`page of ${page.id} for ${page.viewer}`, asText(read))
    },
  )
}

function readSessions(folder: string, { said }: Answers) {
  const db = new DatabaseSync(join(folder, 'users.sqlite'))
  const kept = db
    .prepare(
      "SELECT path, CAST(body AS TEXT) AS body FROM documents WHERE path LIKE 'sessions/%'",
    )
    .all()
  for (const { path, body } of kept) said.set(String(path), asText(body))
  db.close()
}

/** Everything one version gives, prepared as `way` says. */
async function answersOf(
  checkout: string,
  films: number,
  way: (typeof WAYS)[number],
): Promise<Answers> {
  const version = await openVersion(resolve(checkout), films, false)
  const { folder, engine, name } = version
  const answers: Answers = {
    name: `${name}, ${way}`,
    said: new Map(),
    lists: {},
  }
  try {
    const data = addKinds(folder)
    const requests = Object.entries(requestsOf(data))
    await inTurn([true, false], async (answer) => {
      setSources(folder, answer)
      await inTurn(
        requests.filter(([kind]) => answer || WITHOUT_SOURCES.includes(kind)),
        async ([kind, given]) => {
          const asked = answer ? kind : `${kind}, no source`
          const request = { ...given, request: asked }
          const opened = await ask(version, way, answers, asked, request)
          if (REDONE.includes(kind))
            await redo(version, answers, asked, request, opened)
        },
      )
    })
    setSources(folder, true)
    await readPages(version, answers, data.films)
    readSessions(folder, answers)
    return answers
  } finally {
    await engine.dispose()
    rmSync(folder, { recursive: true, force: true })
  }
}

// The comparison

/** Where `one` and `other` part, with some text around. */
function firstDifference(one = '', other = '') {
  let at = 0
  while (at < one.length && one[at] === other[at]) at += 1
  const around = (text: string) => text.slice(Math.max(0, at - 60), at + 100)
  return `    ${around(one)}\n    ${around(other)}`
}

/** Prints how `answers` compare with `first`, and says how many differ. */
function compare(first: Answers, answers: Answers) {
  const asked = [...new Set([...first.said.keys(), ...answers.said.keys()])]
  const different = asked.filter(
    (name) => first.said.get(name) !== answers.said.get(name),
  )
  const lists = Object.entries(answers.lists).map(
    ([list, count]) => `${count} ${list}`,
  )
  console.log(
    `- ${answers.name}: ${asked.length} answers, ${different.length} different (lists: ${lists.join(', ') || 'not said'})`,
  )
  for (const name of different.slice(0, 3))
    console.log(
      `  ${name}\n${firstDifference(first.said.get(name), answers.said.get(name))}`,
    )
  return different.length
}

/** Prints what the opens of `first` were, so none is empty unnoticed. */
function describe({ said, name }: Answers) {
  const opened = [...said].flatMap(([asked, text]) => {
    if (asked.includes('/') || asked.startsWith('page of ')) return []
    const { exitCode, output } = JSON.parse(text) as
      | { exitCode: 0; output: { films: Films } }
      | { exitCode: 1; output: { error: { code: string } } }
    return `${asked} ${exitCode === 0 ? output.films.length : output.error.code}`
  })
  console.log(`${name}, the films of each open: ${opened.join('; ')}\n`)
}

async function main() {
  const { values } = parseArgs({
    options: {
      engine: { type: 'string', multiple: true, default: ['.'] },
      films: { type: 'string', default: '0,20000' },
    },
  })
  let different = 0
  await inTurn(values.films.split(',').map(Number), async (films) => {
    console.log(`\n### The fixture and ${films} made-up films\n`)
    let first: Answers | undefined
    await inTurn(
      values.engine.flatMap((checkout) =>
        WAYS.map((way) => ({ checkout, way })),
      ),
      async ({ checkout, way }) => {
        const answers = await answersOf(checkout, films, way)
        if (first === undefined) describe(answers)
        first ??= answers
        different += compare(first, answers)
      },
    )
  })
  process.exitCode = different === 0 ? 0 : 1
}

if (import.meta.main) await main()
