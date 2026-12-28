import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture, ROOT, type Fixture } from '../../engine/test/fixture.ts'
import { connect, failureText, type Connected } from './connect.ts'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_AUDIO_PROFILE,
  importLetterboxd,
  type Vars,
  signIn,
} from '@filmes/engine'
import { zipOf } from '../../engine/test/imports/zip.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'

describe('person', () => {
  const person = (c: Connected, args: Record<string, unknown>) =>
    c.ok('person', args)

  describe('person', () => {
    test('reads and saves a Pessoa playback profile', async () => {
      const c = await connect(useFixture())
      assert.deepEqual(
        (await person(c, { action: 'audio_profile', person: 'teo' })).profile,
        DEFAULT_AUDIO_PROFILE,
      )

      const profile = {
        ...DEFAULT_AUDIO_PROFILE,
        autoplay: false,
        autoSkip: true,
        subtitleAutosync: false,
        maxResolution: 720,
        audioLanguages: ['ja', 'original'],
        onlyAudioLanguages: true,
        onlySubtitleLanguages: true,
        preferredAudioLanguage: 'ja',
        fallbackAudioLanguage: 'ja',
        subtitleScale: 125,
        subtitleSize: 'large',
        subtitleColor: '#4DD0E1',
        subtitleStyle: 'cyan',
        // The Aparência da legenda (#2045).
        subtitleEdge: 'shadow',
        subtitleEdgeWidth: 150,
        subtitleEdgeColor: '#0D2B52',
        subtitleBackground: 42,
        subtitleBackgroundColor: '#424242',
        subtitleFont: 'mono',
        subtitlePosition: '38%',
      }
      assert.equal(
        (
          await person(c, {
            action: 'set_audio_profile',
            person: 'teo',
            audioProfile: profile,
          })
        ).new,
        true,
      )
      assert.deepEqual(
        (await person(c, { action: 'audio_profile', person: 'teo' })).profile,
        profile,
      )
      const legacy = {
        ...profile,
        audioLanguages: undefined,
        onlyAudioLanguages: undefined,
        onlySubtitleLanguages: undefined,
        autoplay: undefined,
        autoSkip: undefined,
        subtitleAutosync: undefined,
        maxResolution: undefined,
        subtitleEdge: undefined,
        subtitleSize: 'small',
      }
      await person(c, {
        action: 'set_audio_profile',
        person: 'teo',
        audioProfile: legacy,
      })
      assert.deepEqual(
        (await person(c, { action: 'audio_profile', person: 'teo' })).profile,
        { ...profile, subtitleSize: 'small', subtitleScale: 87.5 },
      )
    })

    test('sets the names of a title she reads, and every answer says them (#4187)', async () => {
      const c = await connect(useFixture(), 'bruno')
      assert.deepEqual(
        (await person(c, { action: 'title_names', person: 'bruno' }))
          .titleNames,
        { main: 'brazilian', second: 'automatic' },
      )
      const titleNames = { main: 'english', second: 'original' }
      const set = await person(c, {
        action: 'set_title_names',
        person: 'bruno',
        titleNames,
      })
      assert.deepEqual([set.titleNames, set.new], [titleNames, true])

      const { tools } = await c.client.listTools()
      const said = (name: string) =>
        tools.find((tool) => tool.name === name)?.description ?? ''
      for (const name of [
        'recommend',
        'billboard',
        'releases',
        'search_catalog',
      ])
        assert.match(said(name), /secondTitle/, name)
      assert.match(c.client.getInstructions() ?? '', /`secondTitle`/)
      const missing = await c.error('person', {
        action: 'set_title_names',
        person: 'bruno',
      })
      assert.deepEqual(missing.error, {
        code: 'invalid_usage',
        message: 'person set_title_names precisa de: titleNames',
      })
    })

    test('sets an elo weight through Como o app escolhe and undoes it', async () => {
      const c = await connect(useFixture())

      const set = await person(c, {
        action: 'set_settings',
        person: 'teo',
        settings: { links: { cast: 0 } },
      })
      assert.deepEqual([set.settings, set.new], [{ links: { cast: 0 } }, true])
      assert.equal(
        (await person(c, { action: 'settings', person: 'teo' })).values.links
          .cast,
        0,
      )

      await person(c, { action: 'set_settings', person: 'teo', settings: {} })
      assert.deepEqual(
        (await person(c, { action: 'settings', person: 'teo' })).settings,
        {},
      )
      const missing = await c.error('person', {
        action: 'set_settings',
        person: 'teo',
      })
      assert.deepEqual(missing.error, {
        code: 'invalid_usage',
        message: 'person set_settings precisa de: settings',
      })
    })

    test('seen gives the day watched, what she thought and "só eu"; edit changes them and keeps the factId', async () => {
      const c = await connect(useFixture())
      await person(c, { action: 'create', name: 'Ana', slug: 'ana' })

      const today = await person(c, {
        action: 'seen',
        person: 'ana',
        film: 'tt9000101',
      })
      const given = await person(c, {
        action: 'seen',
        person: 'ana',
        film: 'tt9000601',
        rating: '8/10',
        watched: '2026-11-15',
        text: 'Lindo.',
        spoiler: true,
        onlyMe: true,
        seenBefore: true,
      })
      const edited = await person(c, {
        action: 'edit',
        person: 'ana',
        edit: { kind: 'seen', id: given.seen.factId },
        watched: null,
        clear: ['text'],
        onlyMe: false,
      })

      assert.equal(today.seen.watched, '2026-11-20')
      assert.deepEqual(
        [
          given.seen.watched,
          given.seen.text,
          given.seen.spoiler,
          given.seen.private,
          given.seen.rewatch,
        ],
        ['2026-11-15', 'Lindo.', true, true, true],
      )
      assert.equal(edited.edited.factId, given.seen.factId)
      assert.deepEqual(
        [
          edited.edited.watched,
          edited.edited.text,
          edited.edited.private,
          edited.edited.rewatch,
        ],
        [undefined, undefined, undefined, true],
      )
    })

    test('records a Já visto with a Nota out of 10; unseen leaves the film out', async () => {
      const c = await connect(useFixture())

      const seen = await person(c, {
        action: 'seen',
        person: 'teo',
        film: 'tt9000601',
        rating: '8/10',
        date: '2026-11-19',
      })
      const recommendation = await c.ok('recommend', {
        attendees: ['teo'],
        count: 50,
        unseen: true,
      })

      assert.deepEqual([seen.seen.rating, seen.seen.date], [4, '2026-11-19'])
      assert.ok(
        !recommendation.films.some((f: { id: string }) => f.id === 'tt9000601'),
      )
    })

    test('without a login, the Dono of the data signs', async () => {
      const fixture = useFixture()
      const changes = fixture.trackChanges()
      const c = await connect(fixture)

      await person(c, {
        action: 'state',
        person: 'dono',
        text: 'gosto de drama',
      })

      assert.equal(changes()[0]?.author, 'Bruno <bruno@example.org>')
    })

    test('watchlist_add and watchlist_remove keep the Lista do Finder', async () => {
      const c = await connect(useFixture(), 'vera')

      const added = await person(c, {
        action: 'watchlist_add',
        person: 'teo',
        film: 'tt9000301',
      })
      assert.equal(added.new, true)
      assert.equal(added.entry.label, 'Jardim Suspenso')
      assert.equal(added.entry.addedBy, 'vera')

      const removed = await person(c, {
        action: 'watchlist_remove',
        person: 'teo',
        film: 'tt9000301',
      })
      assert.equal(removed.entry.film, 'tt9000301')

      const again = await c.call('person', {
        action: 'watchlist_remove',
        person: 'teo',
        film: 'tt9000301',
      })
      assert.match(failureText(again), /unknown_watchlist/)
    })
  })
})

describe('favorites', () => {
  describe('Favoritos', () => {
    test('set by `favorites`, `view` shows them in her order', async () => {
      const { ok } = await connect(useFixture(), 'bruno')

      await ok('person', {
        action: 'favorites',
        person: 'iara',
        films: ['tt9000103', 'tt9050701'],
      })
      const view = await ok('person', { action: 'view', person: 'iara' })

      assert.deepEqual(
        view.favorites.map((f: { film: string }) => f.film),
        ['tt9000103', 'tt9050701'],
      )
    })

    test('a fifth film is refused', async () => {
      const { error } = await connect(useFixture(), 'bruno')

      const failure = await error('person', {
        action: 'favorites',
        person: 'iara',
        films: [
          'tt9000101',
          'tt9000102',
          'tt9000103',
          'tt9000104',
          'tt9001801',
        ],
      })

      assert.equal(failure.error.code, 'invalid_usage')
    })
  })
})

describe('imports', () => {
  const OLGA = join(ROOT, 'tests/fixture/letterboxd/olga')

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const RECORDED: Vars = { FILMES_GRAVACOES: RECORDINGS }

  const TMDB_ON: Vars = { ...RECORDED, FILMES_TMDB_CHAVE: 'chave-de-teste' }

  /** Olga's Letterboxd export, or only some of its files. */
  const olgaZip = (only?: readonly string[]) =>
    zipOf(
      readdirSync(OLGA)
        .filter((name) => name.endsWith('.csv'))
        .filter((name) => only === undefined || only.includes(name))
        .sort()
        .map((name) => [name, readFileSync(join(OLGA, name))] as const),
    )

  const importZip = (fixture: Fixture, content: Uint8Array, vars: Vars) =>
    fixture.ok(
      importLetterboxd({
        person: 'iara',
        original: 'export.zip',
        content,
        author: AUTHOR,
      }),
      vars,
    )

  describe('import_queue', () => {
    test('asks TMDB again for one Pessoa', async () => {
      const fixture = useFixture()
      // Imported with no TMDB key: Rio Abaixo waits in the queue.
      await importZip(fixture, olgaZip(['watched.csv']), RECORDED)
      const c = await connect(fixture, null, TMDB_ON)

      const result = await c.ok('import_queue', {
        action: 'reprocess',
        person: 'iara',
      })

      assert.deepEqual(result.people, ['iara'])
      // Without a Pessoa, every one.
      assert.deepEqual(
        (await c.ok('import_queue', { action: 'reprocess' })).people,
        ['bruno', 'iara', 'quim', 'rosa', 'teo', 'vera'],
      )
      assert.ok(
        result.resolved.some((i: { name: string }) => i.name === 'Rio Abaixo'),
      )
    })
  })

  describe('import', () => {
    test('imports a shows-only Simkl backup once', async () => {
      const c = await connect(useFixture())
      const input = {
        person: 'vera',
        simklJson: JSON.stringify({
          shows: [{ show: { ids: { imdb: 'tt9050701' } }, user_rating: 8 }],
        }),
      }
      assert.equal((await c.ok('import', input)).shows, 1)
      assert.equal((await c.ok('import', input)).shows, 0)
    })

    test("imports a Pessoa's Netflix history: films are Já vistos, series left out, the rest queued", async () => {
      const c = await connect(useFixture())
      const history = readFileSync(
        join(ROOT, 'tests/fixture/netflix/NetflixViewingHistory.csv'),
        'utf8',
      )

      const report = await c.ok('import', {
        person: 'vera',
        netflixCsv: history,
      })

      assert.deepEqual(report.newFacts, {
        ratings: 0,
        seen: 3,
        stated: 0,
        watchlist: 0,
      })
      assert.equal(report.series, 2)
      assert.deepEqual(
        report.queue.map((item: { name: string }) => item.name),
        ['Reprise', 'Um Filme Que Ninguém Fez'],
      )
      assert.match(report.file, /^imports\/vera\/netflix-[0-9a-f]{64}\.csv$/)
      assert.equal(
        (await c.error('import', { person: 'vera', netflixCsv: 'Title\nx\n' }))
          .error.code,
        'invalid_file',
      )
    })
  })

  describe('export', () => {
    test("hands back Bruno's Notas as IMDb's ratings CSV", async () => {
      const c = await connect(useFixture())

      const result = await c.ok('export', { person: 'dono', format: 'imdb' })

      const lines = result.content.trim().split(/\r?\n/)
      assert.equal(result.person, 'bruno')
      assert.match(lines[0], /^Const,Your Rating,Date Rated,Title,/)
      assert.equal(lines.length - 1, result.ratings)
      assert.ok(result.ratings > 0)
      assert.match(
        failureText(await c.call('export', { person: 'bruno', format: 'csv' })),
        /format/,
      )
    })

    test("hands back Bruno's Notas as the CSV Letterboxd imports", async () => {
      const c = await connect(useFixture())

      const result = await c.ok('export', {
        person: 'dono',
        format: 'letterboxd',
      })

      const lines = result.content.trim().split('\r\n')
      assert.equal(result.format, 'letterboxd')
      assert.equal(lines[0], 'imdbID,Title,Year,Rating10,WatchedDate,Review')
      assert.equal(
        lines.find((line: string) => line.startsWith('tt9000101,')),
        'tt9000101,O Farol de Areia,2012,10,2025-06-01,',
      )
      assert.equal(lines.length - 1, result.ratings)
    })
  })
})

describe('social', () => {
  /** The MCP of a new Conta, as the HTTP edge serves it. */
  const asAccount = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    assert.equal(result.kind, 'account')
    if (result.kind !== 'account') throw new Error('no account')
    return {
      slug: result.login.person,
      mcp: await connect(
        fixture,
        result.login.person,
        {},
        { account: result.account },
      ),
    }
  }

  describe('the Histórico on the MCP', () => {
    test('another Pessoa’s Histórico shows only what her Perfil shows', async () => {
      const fixture = useFixture()
      const ana = await asAccount(fixture, 'ana', 'Ana')
      await ana.mcp.ok('person', {
        action: 'seen',
        person: ana.slug,
        film: 'tt9000101',
      })
      await ana.mcp.ok('person', {
        action: 'seen',
        person: ana.slug,
        film: 'tt9000102',
        onlyMe: true,
      })
      const beto = await asAccount(fixture, 'beto', 'Beto')

      const hers = await beto.mcp.ok('history', { person: ana.slug })

      assert.deepEqual(
        hers.items.map((item: { film: string }) => item.film),
        ['tt9000101'],
      )
    })
  })

  describe('the Listas on the MCP', () => {
    test('a film already on the Lista keeps its place and takes the new note', async () => {
      const fixture = useFixture()
      const { mcp } = await asAccount(fixture, 'ana', 'Ana')
      const created = await mcp.ok('list_create', {
        title: 'Faróis',
        films: ['tt9000101', 'tt9000102'],
      })

      const again = await mcp.ok('list_add_film', {
        list: created.id,
        film: 'tt9000101',
        note: 'revisto',
        position: 2,
      })

      assert.deepEqual(
        again.items.map((i: { film: string; note: string | null }) => [
          i.film,
          i.note,
        ]),
        [
          ['tt9000101', 'revisto'],
          ['tt9000102', null],
        ],
      )
    })

    test('another Conta’s Lista is not found, and a film off the Catálogo is refused', async () => {
      const fixture = useFixture()
      const ana = await asAccount(fixture, 'ana', 'Ana')
      const created = await ana.mcp.ok('list_create', { title: 'Faróis' })
      const beto = await asAccount(fixture, 'beto', 'Beto')

      assert.equal(
        (
          await beto.mcp.error('list_add_film', {
            list: created.id,
            film: 'tt9000101',
          })
        ).error.code,
        'not_found',
      )
      assert.deepEqual((await beto.mcp.ok('lists')).lists, [])
      assert.equal(
        (
          await ana.mcp.error('list_add_film', {
            list: created.id,
            film: 'tt0000001',
          })
        ).error.code,
        'unknown_film',
      )
    })
  })
})
