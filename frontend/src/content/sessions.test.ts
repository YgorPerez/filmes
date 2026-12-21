import { describe, expect, it } from 'vite-plus/test'
import {
  feedbackDraftFor,
  withCorrection,
  draftFor,
  listedSessions,
  sessionPageInput,
  surpriseInput,
  surpriseParam,
  toldSession,
} from './sessions'
import { rateModeInput, programsInput } from '#/content/form-fields'
import {
  galleryHref,
  parseRatingMode,
  ratingModeHref,
  ratingModeSearch,
  exploreModeHref,
  exploreSearch,
  ratingChange,
  ratingFilters,
  rateModeHref,
  parseSeen,
  parseProgramAction,
  programSaveAsked,
  csvColumnsOf,
  csvMappingOf,
  csvPreviewRequest,
  csvTextOf,
  guessColumn,
  refusedForm,
} from './gallery-search'
import { markSeenInput } from './gallery'
import { requestInput } from '#/content/session-mutations'
import { movedPart, myTastePath, myTasteTab, myTasteTabParam } from './paths'
import {
  noteToken,
  ownerView,
  pathSlug,
  requireAdmin,
  requireOwner,
} from './owner'
import { childLimitOf, plainWarnings, input } from './form-fields'
import {
  countRequestOf,
  dropped,
  listDone,
  listRefusal,
  reorderFilms,
} from './session-request'
import { showActionInput } from '#/content/gallery'
import {
  parseShowMarking,
  readShowDone,
  showDoneQuery,
  showSearch,
  type ShowDone,
  FLAG_REASONS,
  moderationBack,
  moderationSearch,
  parseModeration,
  profilePath,
  commentParam,
  historyWatchPath,
  isReactionAnswer,
  parseReactionForm,
  reactionsHref,
  watchedPath,
  watchPagePath,
} from './person-action'
import { listEdit, editOf } from './lists'
import { moderationActionInput, reactionsInput } from '#/content/lists'
import { FLAG_REASONS as ENGINE_REASONS } from '@filmes/engine'

describe('sessions', () => {
  // The Feedback form's loader: a page without `?nota=` has no draft.

  it('a Feedback form without a note has no draft', async () => {
    expect(await feedbackDraftFor(undefined)).toBeNull()
  })

  it('without a correction, the open page and what the search kept', () => {
    expect(withCorrection('open', null, null, undefined)).toEqual({
      page: 'open',
      draft: null,
      noted: false,
      correcting: false,
    })
    expect(withCorrection('unknown', { a: 1 }, 'unknown', undefined)).toEqual({
      page: 'unknown',
      draft: { a: 1 },
      noted: true,
      correcting: false,
    })
  })

  it('a correction gives its page, what was told and the film told (#344)', () => {
    const told = { page: 'told', film: 'tt1', draft: { bruno: 'nota:9' } }
    expect(withCorrection('unknown', null, told, undefined)).toEqual({
      page: 'told',
      draft: { bruno: 'nota:9' },
      noted: false,
      correcting: true,
      film: 'tt1',
      nothing: false,
    })
    // What the search kept, and the film it picked, win.
    expect(
      withCorrection('unknown', { bruno: 'nota:3' }, told, 'tt2'),
    ).toMatchObject({
      draft: { bruno: 'nota:3' },
      noted: true,
      film: 'tt2',
    })
    // "Não vimos nada" told comes marked.
    expect(
      withCorrection('unknown', null, { ...told, film: null }, undefined),
    ).toMatchObject({ film: undefined, nothing: true })
  })

  it('a Feedback only Como foi wrote fills the form without correcting it (#1074)', () => {
    const told = {
      page: 'told',
      film: 'tt1',
      draft: { iara: { reaction: 'nota:8' } },
      partial: true as const,
    }
    expect(withCorrection('unknown', null, told, undefined)).toEqual({
      page: 'told',
      draft: { iara: { reaction: 'nota:8' } },
      noted: false,
      correcting: false,
      merging: true,
      film: 'tt1',
      nothing: false,
    })
  })

  // The rating mode's query and Pronto's form (#569), and the poster's Já vi
  // form (#562): what the page sends goes through, the rest is dropped.

  const formOf = (fields: readonly (readonly [string, string | Blob])[]) => {
    const form = new FormData()
    for (const [name, value] of fields) form.append(name, value)
    return form
  }

  describe('ratingModeSearch', () => {
    it('keeps a slug and a known refusal, and drops the rest', () => {
      expect(ratingModeSearch({ pessoa: 'teo', erro: 'dono' })).toEqual({
        pessoa: 'teo',
        erro: 'dono',
      })
      expect(ratingModeSearch({ pessoa: 'Não É Slug', erro: 'xpto' })).toEqual(
        {},
      )
    })

    it('keeps the Sagas shelf (#1508), which the browse never reads', () => {
      const search = ratingModeSearch({
        sagas: 'sim',
        pessoa: 'teo',
        q: 'cais',
      })
      expect(search).toEqual({ sagas: 'sim', pessoa: 'teo', q: 'cais' })
      expect(ratingModeSearch({ sagas: 'nao' })).toEqual({})
      expect(ratingModeHref({ pessoa: 'teo', sagas: 'sim' })).toBe(
        '/explorar?avaliar=1&pessoa=teo&sagas=sim',
      )
    })
  })

  describe('the mode switch (#1803)', () => {
    it('keeps previously rated titles in the same search when entering Dar notas', () => {
      const filters = { tipo: 'serie', q: 'cais', ordem: 'nota' } as const
      const url = new URL(rateModeHref(filters), 'https://example.org')
      const search = ratingModeSearch(Object.fromEntries(url.searchParams))
      expect(ratingFilters(search)).toEqual(filters)
      expect(exploreModeHref(search)).toBe(galleryHref(filters))
    })

    it('takes Explorar to Dar notas with Já vi and Onde assistir', () => {
      expect(
        rateModeHref({
          q: 'cais',
          genero: 'Drama',
          'sem-decada': 1990,
          ordem: 'nota',
          curadoria: 'criterion',
          visto: 'sim',
          servico: '8',
          'sem-servico': '337',
          oferta: 'aluguel',
        }),
      ).toBe(
        '/explorar?avaliar=1&q=cais&genero=Drama&sem-decada=1990&servico=8&sem-servico=337&curadoria=criterion&oferta=aluguel&visto=sim&ordem=nota',
      )
    })

    it('takes Dar notas back to Explorar with the same filters', () => {
      const search = ratingModeSearch({
        q: 'cais',
        genero: 'Drama',
        ordem: 'nota',
        pessoa: 'teo',
        feito: '3',
        sagas: 'sim',
      })
      expect(exploreModeHref(search)).toBe(
        '/explorar?q=cais&genero=Drama&ordem=nota',
      )
    })
  })

  describe('the default seen filter (#1977)', () => {
    it('reads Já vi? Não as Dar notas’ default, never into Explorar (#1977)', () => {
      const implied = exploreSearch({ avaliar: '1', genero: 'Drama' })
      expect(implied).toEqual({ avaliar: 1, genero: 'Drama' })
      expect(ratingFilters(implied).visto).toBe('nao')
      expect(exploreModeHref(implied)).toBe('/explorar?genero=Drama')
      // Another filter keeps the default out of the address.
      expect(
        ratingChange({ genero: 'Drama', visto: 'nao', ordem: 'nota' }, implied),
      ).toEqual({ genero: 'Drama', ordem: 'nota', pessoa: undefined })
      // Taking it away is todos=1, and the films she saw count again.
      const cleared = ratingChange({ genero: 'Drama' }, implied)
      expect(cleared).toEqual({ genero: 'Drama', todos: 1, pessoa: undefined })
      expect(ratingFilters(cleared).visto).toBeUndefined()
      // A Já vi? she picked herself goes both ways.
      const picked = exploreSearch({ avaliar: '1', visto: 'nao' })
      expect(ratingFilters(picked).visto).toBe('nao')
      expect(exploreModeHref(picked)).toBe('/explorar?visto=nao')
      expect(ratingChange({ visto: 'sim' }, implied)).toEqual({
        visto: 'sim',
        pessoa: undefined,
      })
    })
  })

  describe('parseRatingMode', () => {
    it('reads the Notas and the films seen without one', () => {
      expect(
        parseRatingMode(
          rateModeInput.read(
            formOf([
              ['nota.tt9000101', ' 8 '],
              ['visto.tt9000102', ''],
            ]),
          ),
        ),
      ).toEqual({
        ratings: [{ film: 'tt9000101', rating: 8 }],
        seen: ['tt9000102'],
      })
    })

    it('refuses a field the page never sends, a file, or nothing', () => {
      expect(
        parseRatingMode(rateModeInput.read(formOf([['outro', '8']]))),
      ).toBeNull()
      expect(() =>
        rateModeInput.read(formOf([['nota.tt9000101', new Blob(['8'])]])),
      ).toThrow('Expected text')
      expect(
        parseRatingMode(rateModeInput.read(formOf([['nota.tt9000101', '11']]))),
      ).toBeNull()
      expect(parseRatingMode(rateModeInput.read(formOf([])))).toBeNull()
    })
  })

  const markOf = (fields: [string, string][]) =>
    markSeenInput.read(formOf(fields))

  describe('parseSeen', () => {
    it('reads "Vi, sem nota", "reveria" and a Nota', () => {
      const mark = (nota: string) =>
        parseSeen(
          markOf([
            ['filme', 'tt9000101'],
            ['nota', nota],
          ]),
        )
      expect(mark('sem')).toEqual({
        kind: 'mark',
        film: 'tt9000101',
        said: 'seen',
      })
      expect(mark('reveria')).toEqual({
        kind: 'mark',
        film: 'tt9000101',
        said: 'rewatch',
      })
      expect(mark('7')).toEqual({ kind: 'mark', film: 'tt9000101', said: 7 })
    })

    it('refuses a bad film, a file, and more than two undo tokens', () => {
      expect(
        parseSeen(
          markOf([
            ['filme', 'x'],
            ['nota', 'sem'],
          ]),
        ),
      ).toBeNull()
      expect(() =>
        markSeenInput.read(
          formOf([
            ['filme', new Blob(['tt9000101'])],
            ['nota', 'sem'],
          ]),
        ),
      ).toThrow('Expected text')
      expect(
        parseSeen(
          markOf([
            ['desfazer', 'seen:a'],
            ['desfazer', 'seen:b'],
            ['desfazer', 'seen:c'],
          ]),
        ),
      ).toBeNull()
      expect(parseSeen(markOf([['desfazer', 'seen:a']]))).toEqual({
        kind: 'undo',
        tokens: ['seen:a'],
      })
    })
  })

  // The Programas' forms (#635): what Meu gosto posts, when a session form
  // asks to save itself.

  const form = (fields: [string, string][]) => {
    const body = new FormData()
    for (const [name, value] of fields) body.append(name, value)
    return body
  }

  describe('programSaveAsked', () => {
    it('is its button, or Enter with a name typed', () => {
      expect(
        programSaveAsked(requestInput.read(form([['salvar-programa', 'sim']]))),
      ).toBe(true)
      expect(
        programSaveAsked(
          requestInput.read(
            form([
              ['tecla', 'enter'],
              ['programa-nome', 'Sexta'],
            ]),
          ),
        ),
      ).toBe(true)
      expect(
        programSaveAsked(
          requestInput.read(
            form([
              ['tecla', 'enter'],
              ['programa-nome', ' '],
            ]),
          ),
        ),
      ).toBe(false)
      expect(
        programSaveAsked(requestInput.read(form([['programa-nome', 'Sexta']]))),
      ).toBe(false)
    })
  })

  const actionForm = (fields: [string, string][]) =>
    programsInput.read(form(fields))
  describe('parseProgramAction', () => {
    it('reads an edit, a removal and a restore, and nothing else', () => {
      expect(
        parseProgramAction(
          actionForm([
            ['acao', 'editar'],
            ['anterior', 'A'],
            ['nome', ' B '],
          ]),
        ),
      ).toEqual({ kind: 'edit', name: 'B', previous: 'A' })
      expect(
        parseProgramAction(
          actionForm([
            ['acao', 'editar'],
            ['anterior', 'A'],
          ]),
        ),
      ).toEqual({ kind: 'edit', name: '', previous: 'A' })
      expect(parseProgramAction(actionForm([['acao', 'editar']]))).toBeNull()
      expect(
        parseProgramAction(
          actionForm([
            ['acao', 'tirar'],
            ['nome', 'A'],
          ]),
        ),
      ).toEqual({ kind: 'remove', name: 'A' })
      expect(parseProgramAction(actionForm([['acao', 'tirar']]))).toBeNull()
      expect(parseProgramAction(actionForm([['acao', 'restaurar']]))).toEqual({
        kind: 'restore',
      })
      expect(parseProgramAction(actionForm([['acao', 'outra']]))).toBeNull()
    })
  })

  describe('Meu gosto’s tabs (#926)', () => {
    it('opens on Gosto, or the tab the query names', () => {
      expect(myTasteTab({})).toBe('gosto')
      expect(myTasteTab({ aba: 'dados' })).toBe('dados')
      expect(myTasteTab({ aba: 'outra' })).toBe('gosto')
    })

    it('an old Ajustes link lands on O que você disse (#1300)', () => {
      expect(myTasteTab({ aba: 'afinar' })).toBe('disse')
    })

    it('an old Avisos link lands on Conta, which holds them (#1364)', () => {
      expect(myTasteTab({ aba: 'avisos' })).toBe('conta')
      expect(myTasteTabParam('avisos')).toBe('conta')
      expect(myTasteTabParam('outra')).toBeUndefined()
    })

    it('comes back to the tab of the form that posted', () => {
      expect(myTasteTab({ em: 'vetos', feito: 'gravado' })).toBe('disse')
      expect(myTasteTab({ em: 'declarados', feito: 'gravado' })).toBe('disse')
      expect(myTasteTab({ editar: 'declarados:abc123' })).toBe('disse')
      expect(myTasteTab({ editar: 'vetos:abc123' })).toBe('disse')
      expect(myTasteTab({ em: 'vistos', feito: 'gravado' })).toBe('gosto')
      expect(myTasteTab({ em: 'nome', erro: 'nome-usado' })).toBe('conta')
      expect(myTasteTab({ em: 'cuidam' })).toBe('conta')
      expect(myTasteTab({ perfil: 'fechado' })).toBe('conta')
      expect(myTasteTab({ moderacao: 'desbloqueado' })).toBe('conta')
      expect(myTasteTab({ restaurar: 'abc' })).toBe('dados')
      expect(myTasteTab({ 'restauro-erro': 'falha' })).toBe('dados')
      expect(myTasteTab({ erro: 'meus-dados' })).toBe('dados')
      expect(myTasteTab({ programa: 'salvo' })).toBe('gosto')
    })

    it('gives each part its address: Dados and Conta are pages (#1419)', () => {
      expect(myTastePath('gosto')).toBe('/meu-gosto')
      expect(myTastePath('disse')).toBe('/meu-gosto?aba=disse')
      expect(myTastePath('dados', 'conector')).toBe('/meu-gosto/dados#conector')
      expect(myTastePath('conta', 'perfil')).toBe('/meu-gosto/conta#perfil')
    })

    it('sends an old tab link or a form’s answer on to its page (#1419)', () => {
      expect(movedPart('?aba=dados')).toBe('/meu-gosto/dados')
      expect(movedPart('?aba=conta')).toBe('/meu-gosto/conta')
      expect(movedPart('?aba=avisos')).toBe('/meu-gosto/conta')
      expect(movedPart('?feito=gravado&em=nome')).toBe(
        '/meu-gosto/conta?feito=gravado&em=nome',
      )
      expect(movedPart('?restauro=feito')).toBe(
        '/meu-gosto/dados?restauro=feito',
      )
      expect(movedPart('')).toBeNull()
      expect(movedPart('?aba=disse')).toBeNull()
      expect(movedPart('?em=vistos&feito=gravado')).toBeNull()
    })
  })

  // The checks every Dono server function runs before acting: a Dono, an
  // admin, a slug, a note's token, and what the pages may know of her.

  const BRUNO = {
    name: 'Bruno',
    person: 'bruno',
    admin: false,
    email: 'bruno@example.com',
  }

  describe('the Dono checks', () => {
    it('refuses a call without a Dono, and an admin call without admin', () => {
      expect(() => requireOwner(null)).toThrow('Dono required')
      expect(() => requireOwner(BRUNO)).not.toThrow()
      expect(() => requireAdmin(null)).toThrow('Dono required')
      expect(() => requireAdmin(BRUNO)).toThrow('admin required')
      expect(() => requireAdmin({ ...BRUNO, admin: true })).not.toThrow()
    })

    it('takes only a non-empty slug and a note’s token', () => {
      expect(pathSlug('iara')).toBe('iara')
      expect(() => pathSlug('')).toThrow('slug required')
      expect(() => pathSlug(3)).toThrow('slug required')
      expect(noteToken('abc-123')).toBe('abc-123')
      expect(() => noteToken('a b')).toThrow('note token required')
      expect(() => noteToken(undefined)).toThrow('note token required')
    })

    it('shows the pages the Dono’s public fields, and nothing without one', () => {
      expect(ownerView({ ...BRUNO, slug: 'x' } as typeof BRUNO)).toEqual(BRUNO)
      expect(ownerView(null)).toBeNull()
    })
  })

  // The child's rule in the Cartaz's strip (#1212): ClassInd's steps, as the
  // cards' badges, and the age.

  const OMDB =
    'OMDb sem chave de API (defina FILMES_OMDB_CHAVE); filmes sem classificação local saem da Sessão com criança'

  const rule = (childMaxRating?: string, childAge?: number) =>
    plainWarnings([OMDB], childLimitOf({ childMaxRating, childAge }))

  it('says the limit in ClassInd steps, with the age', () => {
    expect(rule('12', 13)).toEqual([
      'Criança de 13 anos: só entram filmes com classificação conhecida até 12.',
    ])
    expect(rule('L', 4)).toEqual([
      'Criança de 4 anos: só entram filmes livres, com classificação conhecida.',
    ])
  })

  it('never writes a 6, which ClassInd does not have', () => {
    const [line] = rule('6', 8)
    expect(line).toBe(
      'Criança de 8 anos: só entram filmes livres ou que outro país libera a partir de 6 anos, com classificação conhecida.',
    )
    expect(line).not.toMatch(/até 6/u)
  })

  it('a child with no age has only free films', () => {
    expect(rule('L', 0)).toEqual([
      'Só entram filmes livres, com classificação conhecida.',
    ])
    expect(rule()).toEqual(['Só entram filmes com classificação conhecida.'])
  })

  // Pedir filme's live count (#1634): the request as the Galeria counts the
  // Candidatos, and what it leaves out.

  describe('countRequestOf', () => {
    it('counts the Candidatos of the list filters, the years and the minimums', () => {
      const asked = countRequestOf({
        kind: 'show',
        since: 1990,
        minRating: 8,
        filters: {
          include: { genres: ['Drama'], services: [8] },
          exclude: { countries: ['Q30'] },
          topRated: true,
        },
      })

      expect(asked.request).toEqual({
        candidates: true,
        kind: 'show',
        since: 1990,
        minRating: 8,
        topRated: true,
        include: { genres: ['Drama'] },
        exclude: { countries: ['Q30'] },
      })
      expect(asked.narrowing).toEqual(['limites', 'genero', 'origem'])
      expect(asked.uncounted).toEqual(['services'])
    })

    it('reads "Só esses climas", Com fulano and the "só" tags as the include side', () => {
      const asked = countRequestOf({
        onlyMoods: ['leve'],
        withPeople: ['Q1'],
        onlyTags: ['heist'],
        filters: { include: { moods: ['tenso'] } },
      })

      expect(asked.request.include).toEqual({
        moods: ['tenso', 'leve'],
        people: ['Q1'],
        tags: ['heist'],
      })
      expect(asked.narrowing).toEqual(['clima', 'parecido', 'tags'])
    })
  })

  describe('countRequestOf duration and unsupported filters', () => {
    it('counts the duration, the Tempo step narrowing it', () => {
      const asked = countRequestOf({ minDuration: 90, maxDuration: 120 })

      expect(asked.request).toEqual({
        candidates: true,
        minDuration: 90,
        maxDuration: 120,
      })
      expect(asked.narrowing).toEqual(['tempo'])
      expect(asked.uncounted).toEqual([])
    })

    it('names what it cannot count, and counts nothing for it', () => {
      const asked = countRequestOf({
        onlyOurs: {},
        child: 9,
        noSad: true,
        watchlistOnly: true,
        similar: ['tt0000001'],
      })

      expect(asked.request).toEqual({ candidates: true })
      expect(asked.uncounted).toEqual([
        'services',
        'child',
        'themes',
        'lists',
        'similar',
      ])
      expect(asked.narrowing).toEqual([])
    })
  })

  // What the Sessions' server functions decide before and after the
  // engine: which Sessions "para contar" lists, the Session page's input,
  // and the told Session a Feedback link finds.

  const THERE = [{ owner: true }, { owner: false }]
  const SESSIONS = [
    { id: 'aberta', open: true, chosen: null, attendees: THERE },
    {
      id: 'vimos',
      open: false,
      chosen: { title: 'Fronteira' },
      attendees: THERE,
    },
    { id: 'nada', open: false, chosen: null, attendees: [{ owner: false }] },
  ]

  describe('the Sessions server functions', () => {
    it('lists every Session, or only the open ones for “para contar”', () => {
      expect(listedSessions(SESSIONS, false)).toBe(SESSIONS)
      expect(listedSessions(SESSIONS, true)?.map((s) => s.id)).toEqual([
        'aberta',
      ])
      expect(listedSessions(null, true)).toBeNull()
      expect(listedSessions(null, false)).toBeNull()
    })

    it('takes the Session’s slug and only a note’s token', () => {
      expect(sessionPageInput({ session: 's1', note: 'tok-1' })).toEqual({
        session: 's1',
        note: 'tok-1',
      })
      expect(sessionPageInput({ session: 's1', note: '../x' })).toEqual({
        session: 's1',
        note: undefined,
      })
      expect(() => sessionPageInput(undefined)).toThrow('slug required')
    })

    it('reads Surpreenda-me’s drawn films from the address (#652)', () => {
      expect(surpriseParam('sim')).toEqual([])
      expect(surpriseParam('tt1,tt22')).toEqual(['tt1', 'tt22'])
      expect(surpriseParam('tt1,../x')).toBeUndefined()
      expect(surpriseParam(['tt1'])).toBeUndefined()
      expect(surpriseParam(`tt${'1'.repeat(2001)}`)).toBeUndefined()
      expect(surpriseInput({ session: 's1', after: 'tt1' })).toEqual({
        session: 's1',
        after: ['tt1'],
      })
      expect(surpriseInput({ session: 's1', after: 'x' })).toEqual({
        session: 's1',
        after: [],
      })
    })

    it('finds what a told Session saw, and nothing for an open or unknown one', () => {
      // `mine`: the Dono looking was there, and may correct it (#344).
      expect(toldSession(SESSIONS, 'vimos')).toEqual({
        title: 'Fronteira',
        mine: true,
      })
      expect(toldSession(SESSIONS, 'nada')).toEqual({
        title: null,
        mine: false,
      })
      expect(toldSession(SESSIONS, 'aberta')).toBeUndefined()
      expect(toldSession(null, 'vimos')).toBeUndefined()
    })

    it('a page with neither a note nor a Session to repeat has no draft', async () => {
      expect(await draftFor(undefined)).toBeNull()
    })
  })

  // Continuar assistindo (#520): the marking forms' fields, and the query a
  // marking comes back with, read back as what happened.

  const showProgressForm = (fields: Record<string, string | string[]>) => {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields))
      for (const one of [value].flat()) body.append(name, one)
    return showActionInput.read(body)
  }

  describe('parseShowMarking', () => {
    it('needs the show and, for a marking, the episode it goes up to', () => {
      expect(parseShowMarking(showProgressForm({ ate: 'tt12' }))).toBeNull()
      expect(
        parseShowMarking(showProgressForm({ serie: 'Vila', ate: 'tt12' })),
      ).toBeNull()
      expect(parseShowMarking(showProgressForm({ serie: 'tt1' }))).toBeNull()
      expect(
        parseShowMarking(showProgressForm({ serie: 'tt1', ate: 'tt12' })),
      ).toEqual({
        kind: 'mark',
        show: 'tt1',
        upTo: 'tt12',
        now: false,
      })
    })

    it('undoes only episodes it can name', () => {
      expect(
        parseShowMarking(showProgressForm({ serie: 'tt1', acao: 'desfazer' })),
      ).toBe(null)
      expect(
        parseShowMarking(
          showProgressForm({
            serie: 'tt1',
            acao: 'desfazer',
            episodio: ['tt11', 'T1E2'],
          }),
        ),
      ).toBeNull()
      expect(
        parseShowMarking(
          showProgressForm({
            serie: 'tt1',
            acao: 'desfazer',
            episodio: ['tt11', 'tt12'],
          }),
        ),
      ).toEqual({ kind: 'undo', show: 'tt1', episodes: ['tt11', 'tt12'] })
    })
  })

  describe('the query a marking comes back with', () => {
    it('keeps what it can read and drops the rest', () => {
      expect(
        showSearch({
          serie: 'tt1',
          resultado: 'marcado',
          marcados: 'tt11,tt12',
        }),
      ).toEqual({
        serie: 'tt1',
        resultado: 'marcado',
        marcados: 'tt11,tt12',
      })
      expect(
        showSearch({ serie: 'Vila', resultado: 'talvez', marcados: 'T1E1' }),
      ).toEqual({
        serie: undefined,
        resultado: undefined,
        marcados: undefined,
      })
      expect(showSearch({ serie: 1, resultado: 2, marcados: 3 })).toEqual({
        serie: undefined,
        resultado: undefined,
        marcados: undefined,
      })
    })

    it('reads back each result, and nothing without the show or the result', () => {
      const back = (done: ShowDone) =>
        readShowDone(showSearch(showDoneQuery(done)))
      const done: ShowDone[] = [
        { kind: 'marked', show: 'tt1', episodes: ['tt11', 'tt12'] },
        { kind: 'undone', show: 'tt1' },
        { kind: 'refused', show: 'tt1' },
      ]
      for (const one of done) expect(back(one)).toEqual(one)
      expect(readShowDone({ serie: 'tt1', resultado: 'marcado' })).toEqual({
        kind: 'marked',
        show: 'tt1',
        episodes: [],
      })
      expect(readShowDone({ serie: 'tt1' })).toBeUndefined()
      expect(readShowDone({ resultado: 'desfeito' })).toBeUndefined()
    })
  })
})

describe('csv-map', () => {
  const form = (fields: Record<string, string>) => {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    return data
  }

  describe('csvColumnsOf', () => {
    it.each([
      ['Title,Year,Rating\nA,2001,8', ['Title', 'Year', 'Rating']],
      [
        'Título;Ano;"Nota; 1 a 10"\r\nA;2001;8',
        ['Título', 'Ano', 'Nota; 1 a 10'],
      ],
      ['id\twhen\n', ['id', 'when']],
      ['"Say ""hi""",,x', ['Say "hi"', 'x']],
      ['', []],
    ])('reads the header of %o', (text, columns) => {
      expect(csvColumnsOf(text)).toEqual(columns)
    })
  })

  describe('csvTextOf', () => {
    it('reads UTF-8 without its BOM, and a spreadsheet’s Windows text', () => {
      expect(csvTextOf(new TextEncoder().encode('﻿Título'))).toBe('Título')
      expect(csvTextOf(new Uint8Array([0x54, 0xed, 0x74]))).toBe('Tít')
    })
  })

  describe('guessColumn', () => {
    const columns = ['Const', 'Título', 'Ano', 'Your Rating', 'Created']
    it.each([
      ['imdb', 'Const'],
      ['title', 'Título'],
      ['year', 'Ano'],
      ['rating', 'Your Rating'],
      ['date', 'Created'],
    ] as const)('picks the %s column first', (of, column) => {
      expect(guessColumn(columns, of)).toBe(column)
    })

    it('picks none when no name fits', () => {
      expect(guessColumn(['x'], 'title')).toBe('')
    })
  })

  describe('csvMappingOf', () => {
    it('reads the kind, the columns and the scale', () => {
      expect(
        csvMappingOf(
          form({
            tipo: 'lista',
            'col-imdb': 'Const',
            'col-data': ' Created ',
          }),
        ),
      ).toEqual({ kind: 'watchlist', imdb: 'Const', date: 'Created' })
      expect(
        csvMappingOf(form({ tipo: 'vistos', 'col-nota': 'n', escala: '100' })),
      ).toMatchObject({
        kind: 'seen',
        rating: 'n',
        scale: 100,
      })
    })

    it.each<Record<string, string>>([
      {},
      { tipo: 'x' },
      { tipo: 'notas', escala: '7' },
    ])('refuses %o', (fields) => {
      expect(csvMappingOf(form(fields))).toBeNull()
    })
  })

  describe('csvPreviewRequest', () => {
    const good = {
      person: 'teo',
      original: 'x.csv',
      text: 'a\n',
      mapping: { kind: 'ratings', title: 'a', rating: '', scale: 10 },
    }

    it('keeps a request, empty columns as none', () => {
      expect(csvPreviewRequest(good)).toEqual({
        ...good,
        mapping: { kind: 'ratings', title: 'a', scale: 10 },
      })
    })

    it.each([
      null,
      { ...good, person: '' },
      { ...good, text: 3 },
      { ...good, mapping: { kind: 'other' } },
      { ...good, mapping: { kind: 'seen', scale: 7 } },
    ])('throws on %o', (value) => {
      expect(() => csvPreviewRequest(value)).toThrow(
        'CSV preview request required',
      )
    })
  })

  describe('refusedForm, the CSV', () => {
    it('keeps a refused CSV post under its form', () => {
      expect(refusedForm('pedido', 'csv')).toBe('csv')
      expect(refusedForm('arquivo', 'csv')).toBe('csv')
      expect(refusedForm('falha', 'csv')).toBeNull()
    })
  })

  describe('the Listas forms', () => {
    it('keep only the notices and refusals they know', () => {
      expect(listDone('salva')).toBe('salva')
      expect(listDone('<b>')).toBeUndefined()
      expect(listRefusal('muitos')).toBe('muitos')
      expect(listRefusal(3)).toBeUndefined()
    })

    it('move a film one place, and keep the order past either end', () => {
      expect(reorderFilms(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
      expect(reorderFilms(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b'])
      expect(reorderFilms(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c'])
      expect(reorderFilms(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c'])
      expect(reorderFilms(['a', 'b', 'c'], -1, 1)).toEqual(['a', 'b', 'c'])
      expect(reorderFilms(['a', 'b', 'c'], 3, -1)).toEqual(['a', 'b', 'c'])
    })

    it('drop a dragged film where it lands, inside the list', () => {
      expect(dropped(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
      expect(dropped(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b'])
      expect(dropped(['a', 'b', 'c'], 0, 9)).toEqual(['b', 'c', 'a'])
      expect(dropped(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'b', 'c'])
      expect(dropped(['a', 'b', 'c'], -1, 0)).toEqual(['a', 'b', 'c'])
      expect(dropped(['a', 'b', 'c'], 3, 0)).toEqual(['a', 'b', 'c'])
    })

    it('keeps notes with their film and validates each item on the server', () => {
      const form = new FormData()
      form.set('titulo', ' Mar ')
      form.set('buscar', 'farol')
      form.set('tecla', 'enter')
      const items = [
        { film: 'tt1', note: '' },
        { film: 'tt2', note: 'Rever' },
      ]
      const data = editOf('id', items, form)
      expect(listEdit(data)).toEqual({
        id: 'id',
        title: 'Mar',
        description: '',
        ranked: false,
        visibility: 'private',
        items,
        query: 'farol',
      })
      expect(() =>
        listEdit(
          Object.assign({}, data, { items: [{ film: 'tt1', note: false }] }),
        ),
      ).toThrow('Expected list text')
      expect(() =>
        listEdit(Object.assign({}, data, { visibility: 'other' })),
      ).toThrow('Invalid visibility')
    })
  })

  const moderationFormForm = (fields: Record<string, string>) => {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.set(name, value)
    return moderationActionInput.read(body)
  }

  describe('the Moderação forms', () => {
    it('read a Denúncia with its reason and text', () => {
      expect(
        parseModeration(
          moderationFormForm({
            acao: 'denunciar',
            alvo: 'profile:beto',
            motivo: 'other',
            texto: ' só links ',
          }),
        ),
      ).toEqual({
        kind: 'flag',
        target: 'profile:beto',
        reason: 'other',
        text: 'só links',
      })
      expect(
        parseModeration(
          moderationFormForm({ acao: 'denunciar', alvo: 'profile:beto' }),
        ),
      ).toBeUndefined()
      expect(
        parseModeration(
          moderationFormForm({
            acao: 'denunciar',
            alvo: 'beto',
            motivo: 'spam',
          }),
        ),
      ).toBeUndefined()
    })

    it('read a block, an unblock and the admins’ three answers', () => {
      expect(
        parseModeration(
          moderationFormForm({ acao: 'bloquear', perfil: 'beto' }),
        ),
      ).toEqual({ kind: 'block', handle: 'beto' })
      expect(
        parseModeration(
          moderationFormForm({ acao: 'desbloquear', perfil: 'beto' }),
        ),
      ).toEqual({
        kind: 'unblock',
        handle: 'beto',
      })
      expect(
        parseModeration(moderationFormForm({ acao: 'bloquear' })),
      ).toBeUndefined()
      expect(
        parseModeration(
          moderationFormForm({ acao: 'ocultar', denuncia: '000001' }),
        ),
      ).toEqual({ kind: 'hide', id: '000001' })
      expect(
        parseModeration(
          moderationFormForm({ acao: 'manter', denuncia: '000001' }),
        ),
      ).toEqual({ kind: 'dismiss', id: '000001' })
      expect(
        parseModeration(
          moderationFormForm({ acao: 'ocultar-perfil', denuncia: '000001' }),
        ),
      ).toEqual({
        kind: 'profile-hide',
        id: '000001',
      })
      expect(
        parseModeration(
          moderationFormForm({ acao: 'manter', denuncia: '../x' }),
        ),
      ).toBe(undefined)
      expect(
        parseModeration(moderationFormForm({ acao: 'apagar' })),
      ).toBeUndefined()
    })
  })

  describe('an admin’s Ocultar of an item', () => {
    it('read an admin’s Ocultar of an item, with the reason its author reads', () => {
      expect(
        parseModeration(
          moderationFormForm({
            acao: 'ocultar-item',
            alvo: 'comment:2026-11-20-1',
            motivo: 'spam',
          }),
        ),
      ).toEqual({
        kind: 'hide-target',
        target: 'comment:2026-11-20-1',
        reason: 'spam',
      })
      expect(
        parseModeration(
          moderationFormForm({
            acao: 'ocultar-item',
            alvo: 'comment:2026-11-20-1',
          }),
        ),
      ).toBeUndefined()
    })
  })

  describe('where the Moderação forms go back', () => {
    it('go back only to a page of the site that shows them', () => {
      expect(moderationBack(moderationFormForm({ voltar: '/u/beto' }))).toBe(
        '/u/beto',
      )
      // A watch of the Histórico and an import day (#1747).
      for (const voltar of [
        '/u/beto/historico/ja_visto%3A0123456789ab',
        '/u/beto/historico/letterboxd.2023-03-12',
      ])
        expect(moderationBack(moderationFormForm({ voltar }))).toBe(voltar)
      expect(
        moderationBack(
          moderationFormForm({ voltar: '/u/beto/historico/x%2F%2Fhost' }),
        ),
      ).toBe('/meu-gosto')
      expect(moderationBack(moderationFormForm({ voltar: '/meu-gosto' }))).toBe(
        '/meu-gosto',
      )
      expect(moderationBack(moderationFormForm({ voltar: '/operacoes' }))).toBe(
        '/operacoes',
      )
      for (const voltar of [
        '/u/ana/diario/2026-11-20-1',
        '/u/ana/lista/0a1b2c3d4e',
        '/u/ana/viu/tt9000101',
      ])
        expect(moderationBack(moderationFormForm({ voltar }))).toBe(voltar)
      for (const voltar of [
        '//evil.example',
        'https://evil.example',
        '/sair',
        '/u/ana/sessoes/1',
      ])
        expect(moderationBack(moderationFormForm({ voltar }))).toBe(
          '/meu-gosto',
        )
      expect(moderationBack(moderationFormForm({}))).toBe('/meu-gosto')
    })

    it('keep only a notice or a reason the pages know', () => {
      expect(
        moderationSearch({ moderacao: 'bloqueado', 'moderacao-erro': 'texto' }),
      ).toEqual({
        moderacao: 'bloqueado',
        'moderacao-erro': 'texto',
      })
      expect(
        moderationSearch({ moderacao: '<b>', 'moderacao-erro': 3 }),
      ).toEqual({
        moderacao: undefined,
        'moderacao-erro': undefined,
      })
    })

    it('offer the engine’s reasons', () => {
      expect(FLAG_REASONS).toEqual(ENGINE_REASONS)
    })

    it('give the address of a Perfil', () => {
      expect(profilePath('beto')).toBe('/u/beto')
    })
  })

  it('keeps repeated list items aligned with their notes, including blank notes', () => {
    const list = input({ title: 'titulo' }, { films: 'filme', notes: 'nota' })
    const form = new FormData()
    form.set('titulo', 'Sábado')
    form.append('filme', 'tt1')
    form.append('nota', '')
    form.append('filme', 'tt2')
    form.append('nota', 'Rever')
    const data = list.read(form)
    expect(data).toEqual({
      title: 'Sábado',
      films: ['tt1', 'tt2'],
      notes: ['', 'Rever'],
    })
    expect(list.decode(data).notes).toEqual(['', 'Rever'])
  })

  it('preserves per-film and repeated controls without letting them replace named values', () => {
    const ballot = input({ person: 'presente' }, { yes: 'sim' }, 'ratings')
    const form = new FormData()
    form.set('presente', 'ana')
    form.append('nota-tt1', '8')
    form.append('nota-tt1', '9')
    const data = ballot.read(form)
    expect(data).toEqual({
      person: 'ana',
      yes: [],
      ratings: { 'nota-tt1': ['8', '9'] },
    })
    expect(ballot.decode(data).ratings['nota-tt1']).toEqual(['8', '9'])
    expect(() =>
      ballot.decode({ ...data, ratings: { presente: ['bruno'] } }),
    ).toThrow('Duplicate input')
    expect(() => ballot.decode(Object.assign({}, data, { yes: [4] }))).toThrow(
      'Expected text',
    )
    expect(() =>
      ballot.decode(Object.assign({}, data, { person: false })),
    ).toThrow('Expected text')
  })

  it('only forwards declared properties and rejects malformed repeated controls', () => {
    const request = input(
      { rule: 'regra' },
      { attendees: 'presentes' },
      'filters',
    )
    const data = {
      attendees: ['ana'],
      filters: { genero: ['Drama'] },
      extra: 'ignored',
    }
    expect(request.decode(data)).toEqual({
      attendees: ['ana'],
      filters: { genero: ['Drama'] },
    })
    expect(() =>
      request.decode(Object.assign({}, data, { filters: { genero: 'Drama' } })),
    ).toThrow('Expected a list')
    expect(() =>
      request.decode(Object.assign({}, data, { filters: null })),
    ).toThrow('Expected an object')
  })

  const reactionFormForm = (fields: Record<string, string>) => {
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.set(name, value)
    return reactionsInput.read(body)
  }

  describe('the forms of Curtidas and comments', () => {
    it('reads each post, with the page it goes back to', () => {
      const back = '/u/ana/diario/2026-11-20-1'
      expect(
        parseReactionForm(
          reactionFormForm({
            acao: 'curtir',
            alvo: 'list:00ab12',
            voltar: back,
          }),
        ),
      ).toEqual({
        kind: 'heart',
        target: 'list:00ab12',
        back,
      })
      expect(
        parseReactionForm(
          reactionFormForm({
            acao: 'descurtir',
            alvo: 'diary:2026-11-20-1',
            voltar: back,
          }),
        ),
      ).toEqual({ kind: 'unheart', target: 'diary:2026-11-20-1', back })
      expect(
        parseReactionForm(
          reactionFormForm({
            acao: 'comentar',
            alvo: 'diary:2026-11-20-1',
            texto: ' Oi ',
            voltar: back,
          }),
        ),
      ).toEqual({
        kind: 'comment',
        target: 'diary:2026-11-20-1',
        text: ' Oi ',
        back,
      })
      expect(
        parseReactionForm(
          reactionFormForm({
            acao: 'editar-comentario',
            id: '2026-11-20-3',
            voltar: back,
          }),
        ),
      ).toEqual({ kind: 'edit', id: '2026-11-20-3', text: '', back })
      expect(
        parseReactionForm(
          reactionFormForm({
            acao: 'apagar-comentario',
            id: '2026-11-20-3',
            voltar: back,
          }),
        ),
      ).toEqual({ kind: 'remove', id: '2026-11-20-3', back })
    })
  })

  describe('reaction return paths and watched films', () => {
    it('refuses a way back to another site and fields the page never sends', () => {
      for (const voltar of [
        '//evil.example',
        'https://evil.example',
        '/u?x=1',
        '',
      ])
        expect(
          parseReactionForm(
            reactionFormForm({ acao: 'curtir', alvo: 'list:1', voltar }),
          ),
        ).toBeNull()
      expect(
        parseReactionForm(reactionFormForm({ acao: 'curtir', voltar: '/' })),
      ).toBeNull()
    })

    it('takes any watch and an import day, from its own page (#1747)', () => {
      const watch = watchPagePath('ana', {
        id: 'ja_visto:0123456789ab',
        target: 'seen:ana.tt9000101',
      })
      expect(watch).toBe('/u/ana/historico/ja_visto%3A0123456789ab')
      expect(
        watchPagePath('ana', {
          id: 'diario:ana:x',
          target: 'diary:2026-11-20-1',
        }),
      ).toBe('/u/ana/historico/2026-11-20-1')
      expect(
        parseReactionForm(
          reactionFormForm({
            acao: 'curtir',
            alvo: 'seen:ana.tt9000101',
            voltar: watch,
          }),
        ),
      ).toEqual({
        kind: 'heart',
        target: 'seen:ana.tt9000101',
        back: watch,
      })
      const day = historyWatchPath('ana', 'letterboxd.2023-03-12')
      for (const alvo of [
        'imports:ana.letterboxd.2023-03-12',
        'imports:ana.trakt.r2023-03-12',
      ])
        expect(
          parseReactionForm(
            reactionFormForm({ acao: 'curtir', alvo, voltar: day }),
          ),
        ).toEqual({ kind: 'heart', target: alvo, back: day })
      for (const alvo of ['imports:ana', 'imports:ana.letterboxd.12-03-2023'])
        expect(
          parseReactionForm(
            reactionFormForm({ acao: 'curtir', alvo, voltar: day }),
          ),
        ).toBeNull()
      // A path with any other escape is no way back.
      expect(
        parseReactionForm(
          reactionFormForm({
            acao: 'curtir',
            alvo: 'list:x1',
            voltar: '/u/ana/%2F%2Fhost',
          }),
        ),
      ).toBeNull()
    })

    it('takes a film she watched as a target, from its page (#1682)', () => {
      const back = watchedPath('ana', 'tt9000101')
      expect(back).toBe('/u/ana/viu/tt9000101')
      expect(
        parseReactionForm(
          reactionFormForm({
            acao: 'curtir',
            alvo: 'seen:ana.tt9000101',
            voltar: back,
          }),
        ),
      ).toEqual({ kind: 'heart', target: 'seen:ana.tt9000101', back })
      for (const alvo of ['seen:ana', 'seen:ana.tt1.tt2', 'seen:.tt1'])
        expect(
          parseReactionForm(
            reactionFormForm({ acao: 'curtir', alvo, voltar: back }),
          ),
        ).toBeNull()
    })
  })

  describe('where a post goes back', () => {
    it('goes back with the answer, the open form and the place', () => {
      expect(reactionsHref('/u/ana/diario/1')).toBe('/u/ana/diario/1')
      expect(
        reactionsHref('/u/ana/diario/1', {
          answer: 'pedido',
          editing: '2026-11-20-1',
          at: 'comentarios',
        }),
      ).toBe(
        '/u/ana/diario/1?reacao=pedido&comentario=2026-11-20-1#comentarios',
      )
      expect(historyWatchPath('ana', '2026-11-20-1')).toBe(
        '/u/ana/historico/2026-11-20-1',
      )
      expect(isReactionAnswer('apagado')).toBe(true)
      expect(isReactionAnswer('x')).toBe(false)
      expect(commentParam('2026-11-20-1')).toBe('2026-11-20-1')
      expect(commentParam('../x')).toBeUndefined()
    })
  })
})
