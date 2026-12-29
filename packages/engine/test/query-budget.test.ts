import budgets from '../../../.github/query-budget.json' with { type: 'json' }
import { expect, test } from 'vite-plus/test'
import {
  accountLogin,
  billboard,
  browseCatalog,
  browseCount,
  feed,
  filmDetails,
  filmTileMeta,
  follow,
  makeEngine,
  personStats,
  readSessionSummary,
  recommendSession,
  shelves,
  staleSessions,
} from '../src/index.ts'
import { signUp } from './data/accounts.ts'
import { onSqlite, suiteFixture, useFixture, type Fixture } from './fixture.ts'
import { measureQueries } from './measure-queries.ts'
import { watch } from './social/watch.ts'

const owner = { owner: 'bruno' }
const operations = {
  home: async ({ ok }: Fixture) => {
    await ok(staleSessions, {}, owner)
    await ok(shelves({ person: 'bruno' }), {}, owner)
  },
  billboard: ({ ok }: Fixture, session: string) =>
    ok(billboard({ session }), {}, owner),
  gallery: async ({ ok }: Fixture) => {
    const page = await ok(browseCatalog({ limit: 24 }), {}, owner)
    await ok(filmTileMeta(page.films.map((film) => film.id)), {}, owner)
  },
  feed: ({ ok }: Fixture) => ok(feed({ viewer: 'ana' }), {}, { owner: 'ana' }),
  filmDetails: ({ ok }: Fixture) =>
    ok(filmDetails({ films: ['tt9055801'] }), {}, owner),
  personStats: ({ ok }: Fixture) =>
    ok(personStats({ person: 'bruno', period: 'all' }), {}, owner),
  sessionPage: async ({ ok }: Fixture, session: string) => {
    await ok(readSessionSummary(session), {}, owner)
  },
}

/** Whether each title is an anime (#3188), looked up by its id. The items of
 * the rule are `anime.test.ts`'s to prove (#4186), so `…` stands for them. */
const ANIME = (films: string) =>
  `(EXISTS (SELECT 1 FROM generos_imdb WHERE filme_id = ${films}.id AND genero = 'Animation') AND (EXISTS (SELECT 1 FROM idiomas_originais WHERE filme_id = ${films}.id AND idioma_id IN (…)) OR EXISTS (SELECT 1 FROM main_countries WHERE film_id = ${films}.id AND country_id IN (…)))) AS anime`

/** Only the entries shown (#3377). */
const SHOWN = (id: string) =>
  `${id} NOT IN (SELECT value FROM json_each(other_releases()))`

// The names of a title (#4187) are `title-names.test.ts`'s to prove, so `…`
// stands for them too.
// The fixture already scans the candidate pool, gallery count/page and
// top-rated films. Allow each exact query once, only on its own path.
const knownScans: Record<string, string[]> = {
  home: [
    `SELECT *, ${ANIME('filmes')} FROM filmes WHERE kind = ? AND votos >= ? AND (nota_imdb IS NULL OR nota_imdb >= ?) AND ${SHOWN('id')} ORDER BY id`,
  ],
  gallery: [
    `SELECT count(*) AS n FROM filmes f WHERE f.kind = ? AND ${SHOWN('f.id')}`,
    `SELECT f.id, … AS titulo, … AS segundo_titulo, f.ano, f.duracao_min, f.nota_imdb, f.votos, f.kind AS kind, ${ANIME('f')}, f.votos AS chave FROM filmes f WHERE f.kind = ? AND ${SHOWN('f.id')} ORDER BY chave DESC, f.id LIMIT ?`,
  ],
  personStats: [
    `SELECT id FROM filmes WHERE kind = 'film' AND votos >= ?1 AND nota_imdb IS NOT NULL AND ${SHOWN('id')} ORDER BY nota_imdb DESC, votos DESC, id LIMIT ?2`,
  ],
}

// One session for the read-only cases.
async function prepare(fixture: Fixture) {
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'] }),
  )
  return { fixture, session }
}

const shared = suiteFixture(prepare)

async function prepareFeed(fixture: Fixture) {
  const state = await prepare(fixture)
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(watch(beto.person, { film: 'tt9000101' }), {}, beto.as)
  return state
}

function checkScans(name: string) {
  const allowed = new Set(knownScans[name])
  const scans: string[] = []
  const check = (sql: string, explain: () => string[]) => {
    const tables = [
      ...sql.matchAll(
        /\b(?:FROM|JOIN)\s+(filmes|titulos|genoma|elenco_principal_imdb)\b(?:\s+(?:AS\s+)?(\w+))?/gi,
      ),
    ]
    if (!tables.length) return
    for (const detail of explain()) {
      const scan = /^SCAN (\w+)/i.exec(detail)?.[1]
      if (
        scan &&
        tables.some(([, table, alias]) => scan === table || scan === alias)
      ) {
        const query = sql
          .trim()
          .replace(/\s+/g, ' ')
          .replace(
            /CASE title_main\(\) .*? AS titulo, .*? AS segundo_titulo/,
            '… AS titulo, … AS segundo_titulo',
          )
          .replace(/IN \('Q\d+'(?:, 'Q\d+')*\)/g, 'IN (…)')
        if (!allowed.delete(query)) scans.push(`${detail}: ${query}`)
      }
    }
  }
  return { check, scans }
}

for (const [name, run] of Object.entries(operations)) {
  test.skipIf(!onSqlite)(`SQLite budget for ${name}`, async () => {
    const { fixture, session } =
      name === 'feed' ? await prepareFeed(useFixture()) : shared()
    const { check, scans } = checkScans(name)
    // Warm only users.sqlite and the works the IMDb lists twice (#3377), read once per database file by the count the
    // app's start makes (`warmGallery`). The rest of the catalog and the operation's results stay cold.
    // Install the observer before warming so reused statements still count.
    const engine = makeEngine(fixture.vars)
    const ok: Fixture['ok'] = async (effect, _, options) => {
      const outcome = await engine.run(effect, options)
      if (outcome.exitCode !== 0) throw new Error(outcome.output.error.message)
      return outcome.output
    }
    const counts = await measureQueries(
      async () => {
        await ok(accountLogin('budget-probe'))
        await ok(browseCount({}))
      },
      () => run({ ...fixture, ok }, session.id),
      check,
    ).finally(engine.dispose)
    expect(scans).toEqual([])
    const ceilings: Record<string, number> =
      budgets[name as keyof typeof budgets]
    const violations: string[] = []
    for (const [metric, value] of Object.entries(counts)) {
      const ceiling = ceilings[metric]
      if (!Number.isSafeInteger(ceiling) || value > ceiling)
        violations.push(`${metric}: measured ${value}, ceiling ${ceiling}`)
      else if (ceiling >= 5 && value < ceiling * 0.9)
        violations.push(
          `Lower ${metric} from ${ceiling} to ${value} in .github/query-budget.json`,
        )
    }
    expect(violations).toEqual([])
  })
}
