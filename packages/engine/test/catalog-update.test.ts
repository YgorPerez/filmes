import {
  cpSync,
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { describe, expect, test } from 'vite-plus/test'
import { rebuild, update } from '../src/index.ts'
import { ROOT, useFixture } from './fixture.ts'

// `update` with a source that fails (#4078): what it pins, and what it says it kept. The network is a fake `fetch`.

const RECORDED = join(ROOT, 'tests/fixture/gravacoes/catalogo')
const LAST_WEEK = '2026-11-13'
const THIS_WEEK = '2026-11-20'

const LABELS = 'wikidata-rotulos.json.gz'
const COMPETITIONS = 'wikipedia-competicoes.json.gz'

/** One property only this group asks for, and the group's number. */
const GROUPS: ReadonlyArray<readonly [string, string]> = [
  ['ids', 'P4947'],
  ['elenco', 'P161'],
  ['conteudo', 'P57'],
  ['series', 'P31'],
  ['subgeneros', 'P279'],
  ['colecao', 'P9584'],
  ['criador', 'P170'],
  ['equipe', 'P1040'],
  ['tmdb', 'P4985'],
]

const item = (id: string) => ({
  type: 'uri',
  value: `http://www.wikidata.org/entity/${id}`,
})

const sparql = (bindings: ReadonlyArray<unknown>) =>
  Response.json({ head: { vars: [] }, results: { bindings } })

/** What a request asks for: `imdb:title.basics.tsv.gz`, `ids`, `rotulos`,
 * `edicoes`, `wikipedia`, and for one predicate on the WDQS `ids:P345`. */
interface Asked {
  readonly host: string
  readonly what: string
}

const propertiesOf = (query: string) =>
  [.../VALUES \?p \{([^}]*)\}/.exec(query)![1]!.matchAll(/wdt:(P\d+)/g)].map(
    (match) => match[1]!,
  )

const groupOf = (properties: ReadonlyArray<string>) =>
  GROUPS.find(([, own]) => properties.includes(own))?.[0] ?? 'atores'

const askedOf = (url: URL, query: string): Asked => {
  const host = url.hostname
  if (host === 'en.wikipedia.org') return { host, what: 'wikipedia' }
  if (query === '') return { host, what: url.pathname.split('/').at(-1)! }
  if (query.includes('?ptbr')) return { host, what: 'rotulos' }
  if (query.includes('?festival')) return { host, what: 'edicoes' }
  return { host, what: groupOf(propertiesOf(query)) }
}

/** What each source answers on a week. Each Wikidata group names one item of
 * its own that week, `Q<week><group>`. */
function usualAnswer(week: number, what: string, query: string) {
  if (what.endsWith('.zip'))
    return new Response(readFileSync(join(RECORDED, what)))
  if (what.endsWith('.gz'))
    return new Response(
      gzipSync(readFileSync(join(RECORDED, what.replace(/\.gz$/, '')))),
      {
        headers: {
          'x-amz-meta-run-date': week === 1 ? LAST_WEEK : THIS_WEEK,
        },
      },
    )
  if (what === 'rotulos')
    return sparql(
      [...query.matchAll(/wd:(Q\d+)/g)].map((match) => ({
        valor: item(match[1]!),
      })),
    )
  if (what === 'edicoes')
    return sparql([
      {
        festival: item('Q42369'),
        edition: item(`Q${week}99`),
        article: {
          type: 'uri',
          value: 'https://en.wikipedia.org/wiki/2019_Cannes_Film_Festival',
        },
      },
    ])
  if (what === 'wikipedia')
    return Response.json({
      query: {
        pages: [
          {
            title: '2019 Cannes Film Festival',
            revisions: [{ revid: week, slots: { main: { content: '' } } }],
          },
        ],
      },
    })
  return sparql([
    {
      item: item(itemOf(week, what)),
      p: {
        type: 'uri',
        value: `http://www.wikidata.org/prop/direct/${propertiesOf(query)[0]}`,
      },
      // The kind of a series, or a value no film has.
      valor:
        what === 'series' ? item('Q24856') : { type: 'literal', value: 'x' },
      raiz: item('Q24856'),
    },
  ])
}

/** The network on a week; `answer` replaces an answer, to make one fail. */
const network =
  (week: number, answer: (asked: Asked) => Response | undefined) =>
  (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input)
    const form = new URLSearchParams(
      typeof init?.body === 'string' ? init.body : url.search,
    )
    const query = form.get('query') ?? ''
    const asked = askedOf(url, query)
    return Promise.resolve(
      answer(asked) ?? usualAnswer(week, asked.what, query),
    )
  }

const itemOf = (week: number, group: string) =>
  `Q${week}${10 + GROUPS.findIndex(([name]) => name === group)}`

const refused = (status = 500) => new Response('no', { status })

interface Pin {
  readonly date: string
  readonly sha256: string
}

/** An empty catalog and no manifest, updated week by week. */
function useWeeks() {
  const fixture = useFixture()
  const catalog = join(fixture.root, 'dumps')
  const manifest = join(fixture.root, 'versions.json')
  const vars = {
    FILMES_CATALOGO: catalog,
    FILMES_VERSOES: manifest,
    FILMES_GRAVACOES: undefined,
  }
  const run = (
    week: 1 | 2,
    answer: (asked: Asked) => Response | undefined = () => undefined,
  ) =>
    fixture.run(update({ fetch: network(week, answer) }), {
      ...vars,
      FILMES_HOJE: week === 1 ? LAST_WEEK : THIS_WEEK,
    })
  /** A run that must end well. */
  const updated = async (...args: Parameters<typeof run>) => {
    const outcome = await run(...args)
    expect(outcome.output).not.toHaveProperty('error')
    return outcome.output as unknown as {
      warnings: ReadonlyArray<string>
      kept: ReadonlyArray<{ source: string; date: string; reason: string }>
    }
  }
  const pins = () =>
    (
      JSON.parse(readFileSync(manifest, 'utf8')) as {
        dumps: Record<string, Pin>
      }
    ).dumps
  const file = (name: string) => join(catalog, pins()[name]!.sha256, name)
  /** The items the pinned labels name. */
  const labelled = () =>
    (
      JSON.parse(gunzipSync(readFileSync(file(LABELS))).toString('utf8')) as {
        results: { bindings: ReadonlyArray<{ valor: { value: string } }> }
      }
    ).results.bindings.map(({ valor }) => valor.value.split('/').at(-1))
  return { fixture, manifest, vars, run, updated, pins, file, labelled }
}

const wiki = ({ host }: Asked) =>
  host === 'datasets.imdbws.com' || host === 'files.grouplens.org'
    ? undefined
    : refused()

describe('a source that fails (#4078)', () => {
  test('a Wikidata group keeps its pin, and the labels cover it', async () => {
    const weeks = useWeeks()
    await weeks.updated(1)
    const before = weeks.pins()

    // The WDQS answers the group's first predicate and refuses the second.
    const { kept, warnings } = await weeks.updated(2, ({ host, what }) =>
      what === 'ids' ? refused(host === 'qlever.dev' ? 400 : 500) : undefined,
    )

    const after = weeks.pins()
    expect(after['wikidata-ids.json.gz']).toEqual(
      before['wikidata-ids.json.gz'],
    )
    expect(after['wikidata-elenco.json.gz']!.date).toBe(THIS_WEEK)
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
    expect(kept).toEqual([
      {
        source: 'wikidata-ids',
        date: LAST_WEEK,
        reason: 'QLever: HTTP 400; WDQS: HTTP 500',
      },
    ])
    expect(warnings).toContain(
      `wikidata-ids não foi baixado (QLever: HTTP 400; WDQS: HTTP 500); ficou a cópia de ${LAST_WEEK}`,
    )
    const labelled = weeks.labelled()
    expect(labelled).toContain(itemOf(1, 'ids'))
    expect(labelled).toContain(itemOf(2, 'elenco'))
    expect(labelled).not.toContain(itemOf(1, 'elenco'))
    await weeks.fixture.ok(rebuild, weeks.vars)
  })

  test('Wikidata and Wikipedia out cost only their own freshness', async () => {
    const weeks = useWeeks()
    await weeks.updated(1)
    const before = weeks.pins()

    const { kept } = await weeks.updated(2, wiki)

    const after = weeks.pins()
    expect(after['title.ratings.tsv.gz']!.date).toBe(THIS_WEEK)
    for (const name of Object.keys(before).filter((n) => n.startsWith('wiki')))
      expect(after[name]).toEqual(before[name])
    // The ten groups, the competitions and the labels.
    expect(kept).toHaveLength(12)
    expect(kept.every(({ date }) => date === LAST_WEEK)).toBe(true)
  })
})

describe('labels that fail (#4078)', () => {
  test('labels that fail take the groups back to the copies they cover', async () => {
    const weeks = useWeeks()
    await weeks.updated(1)
    const before = weeks.pins()

    const { kept } = await weeks.updated(2, ({ what }) =>
      what === 'rotulos' ? refused() : undefined,
    )

    const after = weeks.pins()
    for (const name of Object.keys(before).filter((n) => n.startsWith('wiki')))
      expect(after[name]).toEqual(before[name])
    expect(weeks.labelled()).toContain(itemOf(1, 'ids'))
    expect(kept.find(({ source }) => source === 'wikidata-ids')?.reason).toBe(
      'rótulos: QLever: HTTP 500; WDQS: HTTP 500',
    )
  })

  test('labels that fail stay when they cover what came', async () => {
    const weeks = useWeeks()
    await weeks.updated(1)

    // The same items as last week, and only the labels do not come.
    const outcome = await weeks.fixture.ok(
      update({
        fetch: network(1, ({ what }) =>
          what === 'rotulos' ? refused() : undefined,
        ),
      }),
      { ...weeks.vars, FILMES_HOJE: THIS_WEEK },
    )

    expect(outcome.kept.map(({ source }) => source)).toEqual([
      'wikidata-rotulos',
    ])
    expect(weeks.pins()['wikidata-ids.json.gz']!.date).toBe(THIS_WEEK)
  })
})

describe('Wikipedia and IMDb that fail (#4078)', () => {
  test('an error Wikipedia answers with a 200 keeps the last competitions', async () => {
    const weeks = useWeeks()
    await weeks.updated(1)
    const before = weeks.pins()

    const { kept } = await weeks.updated(2, ({ what }) =>
      what === 'wikipedia'
        ? Response.json({ error: { code: 'maxlag', info: 'a server is late' } })
        : undefined,
    )

    expect(weeks.pins()[COMPETITIONS]).toEqual(before[COMPETITIONS])
    expect(kept).toEqual([
      {
        source: 'wikipedia-competicoes',
        date: LAST_WEEK,
        reason: 'a Wikipedia respondeu com um erro',
      },
    ])
  })

  test('IMDb out fails the update and leaves the manifest as it was', async () => {
    const weeks = useWeeks()
    await weeks.updated(1)
    const before = readFileSync(weeks.manifest)

    const outcome = await weeks.run(2, ({ what }) =>
      what === 'title.ratings.tsv.gz' ? refused(404) : undefined,
    )

    expect(outcome.exitCode).toBe(1)
    expect(outcome.output).toEqual({
      error: {
        code: 'update_failed',
        message: 'title.ratings.tsv.gz: HTTP 404',
      },
    })
    expect(readFileSync(weeks.manifest)).toEqual(before)
  })
})

/** `many` rows of a group, each with an item of its own. */
const rows = (many: number) =>
  sparql(
    Array.from({ length: many }, (_, at) => ({
      item: item(`Q${7_919 * (at + 1)}`),
      p: { type: 'uri', value: 'http://www.wikidata.org/prop/direct/P161' },
      valor: { type: 'literal', value: 'x' },
    })),
  )

describe('a Wikidata group that answers too little (#4078)', () => {
  test.each([
    ['no row', 0, 'resposta vazia'],
    [
      'far less than last week',
      1,
      expect.stringMatching(
        /^QLever: resposta pequena demais \(\d+ de \d+ bytes\); WDQS: resposta pequena demais \(\d+ de \d+ bytes\)$/,
      ),
    ],
  ])(
    'a Wikidata group that answers %s keeps its pin',
    async (_, many, reason) => {
      const weeks = useWeeks()
      await weeks.updated(1, ({ what }) =>
        what === 'elenco' ? rows(500) : undefined,
      )
      const before = weeks.pins()

      const { kept } = await weeks.updated(2, ({ what }) =>
        what === 'elenco' ? rows(many) : undefined,
      )

      expect(weeks.pins()['wikidata-elenco.json.gz']).toEqual(
        before['wikidata-elenco.json.gz'],
      )
      expect(kept).toEqual([
        {
          source: 'wikidata-elenco',
          date: LAST_WEEK,
          reason: many === 0 ? `QLever: ${reason}; WDQS: ${reason}` : reason,
        },
      ])
    },
  )
})

describe('an answer with nothing in it (#4078)', () => {
  test('an empty answer of QLever is asked of the WDQS', async () => {
    const weeks = useWeeks()
    await weeks.updated(1)

    const { kept } = await weeks.updated(2, ({ host, what }) =>
      what === 'elenco' && host === 'qlever.dev' ? rows(0) : undefined,
    )

    expect(kept).toEqual([])
    expect(weeks.pins()['wikidata-elenco-P161.json.gz']!.date).toBe(THIS_WEEK)
  })

  test.each([
    ['no edition', 'edicoes', () => sparql([])],
    ['no article', 'wikipedia', () => Response.json({ query: { pages: [] } })],
  ])('competitions with %s keep the last ones', async (_, asked, answer) => {
    const weeks = useWeeks()
    await weeks.updated(1)
    const before = weeks.pins()

    const { kept } = await weeks.updated(2, ({ what }) =>
      what === asked ? answer() : undefined,
    )

    expect(weeks.pins()[COMPETITIONS]).toEqual(before[COMPETITIONS])
    expect(kept.map(({ source }) => source)).toEqual(['wikipedia-competicoes'])
    expect(kept[0]!.reason).toContain('resposta vazia')
  })
})

const NO_COPY = {
  error: {
    code: 'update_failed',
    message:
      'wikidata-ids não foi baixado (QLever: HTTP 500; WDQS: HTTP 500), e o catálogo não tem a cópia anterior',
  },
}
const noIds = ({ what, host }: Asked) =>
  what === 'ids' || (host === 'query.wikidata.org' && what === 'atores')
    ? refused()
    : undefined

describe('a source that fails the whole update (#4078)', () => {
  test('an IMDb file far smaller than the last fails the update', async () => {
    const weeks = useWeeks()
    await weeks.updated(1)
    const before = readFileSync(weeks.manifest)

    const outcome = await weeks.run(2, ({ what }) =>
      what === 'title.akas.tsv.gz'
        ? new Response(gzipSync('titleId\tordering\n'))
        : undefined,
    )

    expect(outcome.output).toEqual({
      error: {
        code: 'update_failed',
        message: expect.stringMatching(
          /^title\.akas\.tsv\.gz: resposta pequena demais \(\d+ de \d+ bytes\)$/,
        ),
      },
    })
    expect(readFileSync(weeks.manifest)).toEqual(before)
  })

  test('a group with no earlier pin fails the update', async () => {
    const weeks = useWeeks()

    const outcome = await weeks.run(1, noIds)

    expect(outcome.output).toEqual(NO_COPY)
    expect(existsSync(weeks.manifest)).toBe(false)
  })

  test.each(['gone', 'changed'])(
    'a group whose pinned file is %s fails the update',
    async (state) => {
      const weeks = useWeeks()
      await weeks.updated(1)
      const before = readFileSync(weeks.manifest)
      const file = weeks.file('wikidata-ids.json.gz')
      if (state === 'gone') rmSync(file)
      else writeFileSync(file, 'x')

      const outcome = await weeks.run(2, noIds)

      expect(outcome.output).toEqual(NO_COPY)
      expect(readFileSync(weeks.manifest)).toEqual(before)
    },
  )
})

const TITLES = 'tmdb-titulos-pt-br.jsonl.gz'
const EXTRAS = 'tmdb-extras.jsonl.gz'

/** A catalog from the recordings, TMDB's among them. */
function useTmdb() {
  const weeks = useWeeks()
  const recordings = join(weeks.fixture.root, 'recordings')
  for (const folder of ['catalogo', 'tmdb'])
    cpSync(join(RECORDED, '..', folder), join(recordings, folder), {
      recursive: true,
    })
  const vars = {
    ...weeks.vars,
    FILMES_GRAVACOES: recordings,
    FILMES_TMDB_CHAVE: 'x',
    FILMES_HOJE: LAST_WEEK,
  }
  /** TMDB does not answer for this film, whose answer the cache lacks. */
  const goOut = () => {
    for (const film of ['tt0108052', 'tt0133093'])
      writeFileSync(
        join(recordings, 'tmdb', `find-${film}-pt-BR.falha.json`),
        JSON.stringify({ motivo: 'HTTP 503' }),
      )
  }
  return { ...weeks, vars, goOut }
}

describe('TMDB, which only fills in (#4078)', () => {
  test('out, it keeps its last dumps', async () => {
    const run = useTmdb()
    await run.fixture.ok(update(), run.vars)
    const before = run.pins()
    run.goOut()

    const updated = await run.fixture.ok(update(), {
      ...run.vars,
      FILMES_HOJE: THIS_WEEK,
      FILMES_CACHE: join(run.fixture.root, 'empty-cache.sqlite'),
    })

    const after = run.pins()
    expect(after['title.ratings.tsv.gz']!.date).toBe(THIS_WEEK)
    expect(after[TITLES]).toEqual(before[TITLES])
    expect(after[EXTRAS]).toEqual(before[EXTRAS])
    expect(updated.kept).toEqual([
      { source: 'tmdb-titulos-pt-br', date: LAST_WEEK, reason: 'HTTP 503' },
      { source: 'tmdb-extras', date: LAST_WEEK, reason: 'HTTP 503' },
    ])
  })

  test('answering almost nothing, it keeps its last dumps', async () => {
    const run = useTmdb()
    await run.fixture.ok(update(), run.vars)
    const before = run.pins()
    // Last week's extras were ten times these.
    const { dumps } = JSON.parse(readFileSync(run.manifest, 'utf8')) as {
      dumps: Record<string, { bytes: number }>
    }
    dumps[EXTRAS]!.bytes *= 10
    writeFileSync(run.manifest, JSON.stringify({ dumps }))

    const updated = await run.fixture.ok(update(), {
      ...run.vars,
      FILMES_HOJE: THIS_WEEK,
    })

    expect(run.pins()[EXTRAS]!.sha256).toBe(before[EXTRAS]!.sha256)
    expect(run.pins()[EXTRAS]!.date).toBe(LAST_WEEK)
    expect(updated.kept).toEqual([
      {
        source: 'tmdb-extras',
        date: LAST_WEEK,
        reason: expect.stringContaining('resposta pequena demais'),
      },
    ])
  })
})

describe('TMDB with no key (#4078)', () => {
  test('without its key, it keeps its last dumps', async () => {
    const run = useTmdb()
    await run.fixture.ok(update(), run.vars)
    const before = run.pins()

    const updated = await run.fixture.ok(update(), {
      ...run.vars,
      FILMES_HOJE: THIS_WEEK,
      FILMES_TMDB_CHAVE: undefined,
    })

    expect(run.pins()[TITLES]).toEqual(before[TITLES])
    expect(updated.kept.map(({ reason }) => reason)).toEqual([
      'sem chave de API',
      'sem chave de API',
    ])
  })
})
