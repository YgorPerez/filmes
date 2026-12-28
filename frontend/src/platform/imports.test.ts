import { describe, expect, it, vi } from 'vite-plus/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type ErrorCode,
  type Outcome,
  type ErrorReason,
  type CsvPreview,
  type Engine,
} from '@filmes/engine'
import { ROOT } from '../../../packages/engine/test/fixture.ts'
import {
  MAX_UPLOAD_BYTES,
  parseImport,
  parseQueue,
  type ImportAction,
  type ImportRun,
  type QueueAction,
} from '#/content/import-form'
import { queueActionInput } from '#/content/import-actions'
import { mutation } from '../../test/mutation'
import { zipOf } from '../../../packages/engine/test/imports/zip.ts'
import { doneOf, importsSearch } from '#/content/gallery-search'
import { PERSON_IMPORTS } from '#/ui/import-status'
import {
  finderFile,
  importAction,
  type ImportDone,
  type Imports,
  type QueueDone,
} from './imports'

describe('imports', () => {
  const BRUNO = {
    person: 'bruno',
    name: 'Bruno',
    email: 'bruno@example.org',
    admin: false,
  }
  const ORIGIN = 'http://localhost'

  const failure = (code: ErrorCode): Outcome<never> => ({
    exitCode: 1,
    output: { error: { code, message: `mensagem de ${code}` } },
  })

  const form = (fields: Record<string, string | Blob>) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return data
  }

  const zipFile = (name = 'export.zip', bytes = [80, 75, 3, 4]) =>
    new File([new Uint8Array(bytes)], name, { type: 'application/zip' })

  const csvFile = new File(['a\n'], 'notas.csv', { type: 'text/csv' })

  const letterboxdZip = new File(
    [new Uint8Array(zipOf([['letterboxd/ratings.csv', 'Date,Name,Year\n']]))],
    'letterboxd.zip',
  )
  const traktZip = new File(
    [new Uint8Array(zipOf([['trakt/ratings-movies.json', '[]']]))],
    'trakt.zip',
  )
  const tvtimeZip = new File(
    [
      new Uint8Array(
        zipOf([['gdpr-data/tracking-prod-records.csv', 'uuid,type\n']]),
      ),
    ],
    'gdpr-data.zip',
  )
  const netflixCsv = new File(
    [
      readFileSync(
        join(ROOT, 'tests/fixture/netflix/NetflixViewingHistory.csv'),
      ),
    ],
    'NetflixViewingHistory.csv',
    {
      type: 'text/csv',
    },
  )
  const imdbCsv = new File(
    [readFileSync(join(ROOT, 'tests/fixture/imdb/vera.csv'))],
    'ratings.csv',
    { type: 'text/csv' },
  )
  const imdbWatchlist = new File(
    [readFileSync(join(ROOT, 'tests/fixture/imdb/teo-watchlist.csv'))],
    'WATCHLIST.csv',
    {
      type: 'text/csv',
    },
  )
  const simklJson = new File(
    [readFileSync(join(ROOT, 'tests/fixture/simkl/SimklBackup.json'))],
    'SimklBackup.json',
    {
      type: 'application/json',
    },
  )
  const simklZip = new File(
    [
      new Uint8Array(
        zipOf([
          [
            'SimklBackup.json',
            readFileSync(join(ROOT, 'tests/fixture/simkl/SimklBackup.json')),
          ],
        ]),
      ),
    ],
    'SimklBackup.zip',
  )

  describe('parseImport', () => {
    it('reads an upload with its name and bytes, of either service', async () => {
      expect(
        await parseImport(form({ acao: 'arquivo', arquivo: zipFile() })),
      ).toEqual({
        kind: 'upload',
        original: 'export.zip',
        content: new Uint8Array([80, 75, 3, 4]),
      })
    })

    it.each([
      'ygorperez',
      '@ygorperez',
      'https://letterboxd.com/ygorperez/',
      'http://www.letterboxd.com/ygorperez',
      'letterboxd.com/ygorperez/films/',
      ' https://Letterboxd.com/ygorperez/rss/ ',
    ])('reads the Letterboxd user out of %o', async (typed) => {
      expect(
        await parseImport(
          form({ acao: 'rss', usuario: typed, consentimento: 'sim' }),
        ),
      ).toEqual({
        kind: 'rss',
        user: 'ygorperez',
      })
    })

    it('asks no consent on the Dono’s own page', async () => {
      expect(
        await parseImport(form({ acao: 'rss', usuario: 'ygorperez' }), true),
      ).toEqual({ kind: 'rss', user: 'ygorperez' })
    })
  })

  describe('parseImport', () => {
    it.each<[Record<string, string | Blob>, ImportAction | string]>([
      [{ acao: 'arquivo' }, 'arquivo'],
      [{ acao: 'arquivo', arquivo: zipFile('vazio.zip', []) }, 'arquivo'],
      [
        { acao: 'rss', usuario: 'olga_farol', consentimento: 'sim' },
        { kind: 'rss', user: 'olga_farol' },
      ],
      [{ acao: 'rss', usuario: 'olga_farol' }, 'consentimento'],
      [{ acao: 'rss', usuario: 'olga farol', consentimento: 'sim' }, 'usuario'],
      [{ acao: 'rss', usuario: '@', consentimento: 'sim' }, 'usuario'],
      [
        {
          acao: 'rss',
          usuario: 'https://trakt.tv/users/olga_farol',
          consentimento: 'sim',
        },
        'usuario',
      ],
      [{ acao: 'rss', consentimento: 'sim' }, 'usuario'],
      [
        { acao: 'remover', arquivo: ' imports/teo/trakt-1.zip ' },
        { kind: 'remove', file: 'imports/teo/trakt-1.zip' },
      ],
      [{ acao: 'remover' }, 'pedido'],
      [{ acao: 'outra' }, 'pedido'],
      // Another CSV, with its mapping (#645).
      [
        {
          acao: 'csv',
          arquivo: csvFile,
          tipo: 'notas',
          'col-titulo': 'Título',
          'col-ano': 'Ano',
          'col-nota': 'Nota',
          escala: '10',
        },
        {
          kind: 'csv',
          original: 'notas.csv',
          content: new Uint8Array([97, 10]),
          mapping: {
            kind: 'ratings',
            title: 'Título',
            year: 'Ano',
            rating: 'Nota',
            scale: 10,
          },
        },
      ],
      [{ acao: 'csv', tipo: 'notas' }, 'arquivo'],
      [{ acao: 'csv', arquivo: csvFile, tipo: 'outro' }, 'pedido'],
      [
        { acao: 'csv', arquivo: csvFile, tipo: 'vistos', escala: '7' },
        'pedido',
      ],
      // Her Trakt (#269): her connection or the username of before, a public
      // profile by its name, @name or address, and another Pessoa's yes.
      [{ acao: 'trakt' }, { kind: 'trakt-sync', user: null }],
      [
        {
          acao: 'trakt',
          usuario: 'https://trakt.tv/users/olga-f',
          consentimento: 'sim',
        },
        { kind: 'trakt-sync', user: 'olga-f' },
      ],
      [
        { acao: 'trakt', usuario: '@olga', consentimento: 'sim' },
        { kind: 'trakt-sync', user: 'olga' },
      ],
      [{ acao: 'trakt', usuario: 'olga' }, 'consentimento'],
      [
        { acao: 'trakt', usuario: 'olga f', consentimento: 'sim' },
        'trakt-usuario',
      ],
    ])('%o → %o', async (fields, expected) => {
      expect(await parseImport(form(fields))).toEqual(expected)
    })
  })

  describe('parseQueue', () => {
    it.each<[Record<string, string>, QueueAction | null]>([
      [
        { acao: 'confirmar', id: 'x-1', filme: ' tt9000303 ' },
        { kind: 'confirm', id: 'x-1', film: 'tt9000303' },
      ],
      [{ acao: 'confirmar', id: 'x-1', filme: '' }, null],
      [
        { acao: 'descartar', id: 'x-1', motivo: 'não é filme' },
        { kind: 'discard', id: 'x-1', reason: 'não é filme' },
      ],
      [
        { acao: 'descartar', id: 'x-1', motivo: '  ' },
        { kind: 'discard', id: 'x-1', reason: 'ignorar' },
      ],
      [{ acao: 'descartar' }, null],
      [{ acao: 'reprocessar' }, { kind: 'reprocess' }],
      [{ acao: 'outra', id: 'x' }, null],
    ])('%o → %o', (fields, expected) => {
      expect(parseQueue(queueActionInput.read(form(fields)))).toEqual(expected)
    })
  })

  // --- the routes' logic, on a stand-in engine ------------------------------------

  function fakeImports(
    result: Outcome<ImportDone> = {
      exitCode: 0,
      output: { notice: 'letterboxd', facts: 12 },
    },
    decided: Outcome<QueueDone> = {
      exitCode: 0,
      output: { notice: 'confirmado' },
    },
    preview: Outcome<CsvPreview> = failure('invalid_usage'),
  ) {
    const calls: unknown[] = []
    const imports: Imports = {
      page: async (person) =>
        person === 'teo'
          ? failure('missing_database')
          : failure('unknown_person'),
      queue: async () => failure('outdated_database'),
      run: async (person, action, author) => {
        calls.push({ person, action, author })
        return result
      },
      decide: async (action, author) => {
        calls.push({ action, author })
        return decided
      },
      preview: async (request) => {
        calls.push(request)
        return preview
      },
    }
    return { imports, calls }
  }

  const post = (
    path: string,
    fields: Record<string, string | Blob>,
    headers: Record<string, string> = { Origin: ORIGIN },
  ) =>
    mutation({
      search: new URL(path, ORIGIN).searchParams,
      headers,
      fields: form(fields),
    })

  const RSS = { acao: 'rss', usuario: 'olga_farol', consentimento: 'sim' }

  describe('importAction', () => {
    it('runs the import as the logged-in Dono and says what came in', async () => {
      const { imports, calls } = fakeImports()
      const response = await importAction(
        post('/importar/teo/acao', RSS),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toBeDefined()
      expect(response.to).toBe('/pessoas/teo/importar?feito=letterboxd')
      expect(calls).toEqual([
        {
          person: 'teo',
          action: { kind: 'rss', user: 'olga_farol' },
          author: { name: 'Bruno', email: 'bruno@example.org' },
        },
      ])
    })
  })

  describe('importAction', () => {
    it('tells Letterboxd, Trakt and Simkl by what the ZIP holds, IMDb by its ratings or Watchlist CSV, Netflix by its history CSV and Simkl by its JSON', async () => {
      const { imports, calls } = fakeImports()
      const upload = (file: File) =>
        importAction(
          post('/importar/teo/acao', { acao: 'arquivo', arquivo: file }),
          'teo',
          BRUNO,
          imports,
          ORIGIN,
        )
      await upload(letterboxdZip)
      await upload(traktZip)
      await upload(imdbCsv)
      await upload(imdbWatchlist)
      await upload(simklJson)
      await upload(simklZip)
      await upload(tvtimeZip)
      await upload(netflixCsv)
      expect(
        calls.map((call) => {
          const { action } = call as { action: ImportRun }
          return action.kind
        }),
      ).toEqual([
        'letterboxd',
        'trakt',
        'imdb',
        'imdb',
        'simkl',
        'simkl',
        'tvtime',
        'netflix',
      ])
      const neither = await upload(
        new File([new Uint8Array(zipOf([['notas.csv', 'x']]))], 'outro.zip'),
      )
      expect(neither.to).toBe('/pessoas/teo/importar?erro=origem')
      const notZip = await upload(zipFile())
      expect(notZip.to).toBe('/pessoas/teo/importar?erro=origem')
      const otherCsv = await upload(
        new File(['Date,Name,Year\n'], 'ratings.csv', { type: 'text/csv' }),
      )
      expect(otherCsv.to).toBe('/pessoas/teo/importar?erro=origem')
      expect(calls).toHaveLength(8)
    })
  })

  describe('importAction', () => {
    it('names the form a refusal came from, so the page shows it there', async () => {
      const { imports } = fakeImports()
      const refused = await importAction(
        post('/importar/teo/acao?de=outro', {
          acao: 'arquivo',
          arquivo: new File(['x'], 'nada.txt'),
        }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(refused.to).toBe('/pessoas/teo/importar?erro=origem&de=outro')
      const profile = await importAction(
        post('/importar/teo/acao?de=perfil', { acao: 'rss', usuario: 'a b' }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(profile.to).toBe('/pessoas/teo/importar?erro=usuario&de=perfil')
    })

    it('brings “Enviar tudo ao Trakt” back to Levar daqui (#1421)', async () => {
      const { imports, calls } = fakeImports()
      const response = await importAction(
        post('/importar/bruno/acao?de=trakt', { acao: 'trakt-enviar' }),
        'bruno',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toMatch(/^\/meu-gosto\/levar\?/)
      expect(calls).toMatchObject([{ action: { kind: 'trakt-send' } }])
    })

    it('takes the RSS without the consent box on the Dono’s own page', async () => {
      const { imports, calls } = fakeImports()
      const response = await importAction(
        post('/importar/bruno/acao', { acao: 'rss', usuario: '@olga_farol' }),
        'bruno',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toBe('/meu-gosto/importar?feito=letterboxd')
      expect(calls).toMatchObject([
        { action: { kind: 'rss', user: 'olga_farol' } },
      ])
    })
  })

  describe('importAction', () => {
    it('sends whoever is not a Dono to the login, and refuses another site', async () => {
      const { imports, calls } = fakeImports()
      const anonymous = await importAction(
        post('/importar/teo/acao', RSS),
        'teo',
        null,
        imports,
        ORIGIN,
      )
      expect(anonymous.to).toBe('/entrar')
      const elsewhere = await importAction(
        post('/importar/teo/acao', RSS, {
          Origin: 'https://elsewhere.example',
        }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(elsewhere.status).toBe(403)
      expect(calls).toEqual([])
    })

    it('refuses the RSS without her consent, and a file too big, before the engine', async () => {
      const { imports, calls } = fakeImports()
      const noConsent = await importAction(
        post('/importar/teo/acao', { acao: 'rss', usuario: 'olga_farol' }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(noConsent.to).toBe('/pessoas/teo/importar?erro=consentimento')
      const big = await importAction(
        post('/importar/teo/acao', RSS, {
          Origin: ORIGIN,
          'Content-Length': String(MAX_UPLOAD_BYTES + 1),
        }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(big.to).toBe('/pessoas/teo/importar?erro=grande')
      expect(calls).toEqual([])
    })
  })

  describe('what a Trakt read or send lacked', () => {
    /** What the engine answers to an import, as the site takes it. */
    const taken = (kind: 'trakt-sync' | 'trakt-send', output: object) =>
      finderFile(
        { run: async () => ({ exitCode: 0, output }) } as unknown as Engine,
        'bruno',
        kind === 'trakt-sync' ? { kind, user: null } : { kind },
        BRUNO,
        false,
      )

    it('says that a Trakt read brought only part of a list (#4779)', async () => {
      const nothing = { ratings: 0, seen: 0, watchlist: 0 }
      const { imports } = fakeImports(
        await taken('trakt-sync', {
          partial: true,
          newFacts: nothing,
          newShowFacts: nothing,
          changes: {
            newRatings: 0,
            newSeen: 0,
            changedRatings: [],
            repeatedRatings: 0,
          },
          unresolved: [],
          episodes: { new: 0 },
        }),
      )
      const { to } = await importAction(
        post('/importar/bruno/acao', { acao: 'trakt' }),
        'bruno',
        BRUNO,
        imports,
        ORIGIN,
      )
      const search = Object.fromEntries(new URL(to!, ORIGIN).searchParams)
      const done = doneOf(importsSearch(search))
      expect(done && PERSON_IMPORTS.notices[done.notice](done)).toContain(
        'pode faltar algo',
      )
    })

    it('says that a send may have arrived, not that it failed (#4779)', async () => {
      expect(
        await taken('trakt-send', {
          history: 0,
          ratings: 0,
          unknown: 0,
          unsure: true,
        }),
      ).toMatchObject({ output: { refusal: 'trakt-duvida' } })
    })
  })

  describe('importAction', () => {
    it.each<[ErrorCode, ErrorReason | undefined, string]>([
      ['invalid_usage', 'trakt_user_missing', 'trakt-usuario'],
      ['source_unavailable', 'trakt_private', 'trakt-privado'],
      ['invalid_usage', 'trakt_not_linked', 'trakt-sem'],
      ['source_unavailable', 'trakt_off', 'trakt-off'],
      ['source_unavailable', 'trakt_stopped', 'trakt-parado'],
      ['source_unavailable', undefined, 'trakt-fonte'],
      ['source_unavailable', 'trakt_partial', 'trakt-incompleto'],
    ])('says why her Trakt was not read: %s %s', async (code, reason, erro) => {
      const { imports, calls } = fakeImports({
        exitCode: 1,
        output: {
          error: {
            code,
            message: 'x',
            ...(reason !== undefined && { reason }),
          },
        },
      })
      const response = await importAction(
        post('/importar/teo/acao', { acao: 'trakt' }),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toBe(`/pessoas/teo/importar?erro=${erro}`)
      expect(calls).toHaveLength(1)
    })

    it.each<[ErrorCode, string]>([
      ['invalid_file', '/pessoas/teo/importar?erro=arquivo'],
      ['invalid_usage', '/pessoas/teo/importar?erro=pedido'],
      ['missing_rss', '/pessoas/teo/importar?erro=rss'],
      ['source_unavailable', '/pessoas/teo/importar?erro=fonte'],
      ['unknown_import', '/pessoas/teo/importar?erro=item'],
      ['quota_exceeded', '/pessoas/teo/importar?erro=limite-imports'],
      ['unknown_person', '/pessoas?erro=pessoa'],
      ['outdated_database', '/pessoas/teo/importar?erro=falha'],
    ])('says why the engine refused: %s', async (code, location) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { imports } = fakeImports(failure(code))
      const response = await importAction(
        post('/importar/teo/acao', RSS),
        'teo',
        BRUNO,
        imports,
        ORIGIN,
      )
      expect(response.to).toBe(location)
      expect(log.mock.calls.length).toBe(code === 'outdated_database' ? 1 : 0)
      log.mockRestore()
    })
  })
})
