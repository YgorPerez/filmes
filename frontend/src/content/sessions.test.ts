import { describe, expect, it } from 'vite-plus/test'
import {
  withCorrection,
  draftFor,
  sessionPageInput,
  surpriseInput,
  toldSession,
} from './sessions'
import { surpriseParam } from './session-request'
import { showSearch } from './show-search'
import { moderationSearch } from './moderation-search'
import { commentParam, isReactionAnswer } from './reaction-search'
import { historyWatchPath } from './history-paths'
import { rateModeInput, programsInput } from '#/content/form-fields'
import {
  parseRatingMode,
  ratingModeHref,
  ratingModeSearch,
  exploreModeHref,
  ratingChange,
  ratingFilters,
  parseSeen,
  parseProgramAction,
  programSaveAsked,
  refusedForm,
} from './gallery-search'
import {
  csvColumnsOf,
  csvMappingOf,
  csvPreviewRequest,
  csvTextOf,
  guessColumn,
} from './import-form'
import {
  exploreHref,
  exploreList,
  exploreRouteSearch,
  listHref,
  rateHref,
} from './explore-search'
import { requestInput } from '#/content/session-mutations'
import { movedPart, myTastePath, myTasteTab, myTasteTabParam } from './paths'
import {
  noteToken,
  ownerView,
  pathSlug,
  requireAdmin,
  requireOwner,
} from './owner'
import { input } from './form-fields'
import { childLimitOf, plainWarnings } from './warnings'
import { dropped, listDone, listRefusal, reorderFilms } from './session-request'
import { countRequestOf, parseRestrictions } from './request-form'
import { requestGuideOf } from './request-fields'
import { startingTags } from '../ui/request-summary'
import { showActionInput } from '#/content/show-action'
import {
  parseShowAction,
  parseShowMarking,
  showDoneQuery,
  type ShowDone,
  parseReactionForm,
  reactionsHref,
  watchedPath,
  watchPagePath,
} from './person-action'
import { readShowDone } from './show-done'
import {
  FLAG_REASONS,
  moderationBack,
  parseModeration,
  profilePath,
} from './moderation-form'
import { listEdit, editOf } from './lists'
import { moderationActionInput } from '#/content/lists'
import { reactionsInput } from '#/content/reactions'
import { FLAG_REASONS as ENGINE_REASONS } from '@filmes/engine'

describe('sessions', () => {
  it('without a correction, the open page and nothing filled', () => {
    expect(withCorrection('open', null)).toEqual({
      page: 'open',
      draft: null,
      correcting: false,
    })
    expect(withCorrection('unknown', 'unknown')).toEqual({
      page: 'unknown',
      draft: null,
      correcting: false,
    })
  })

  it('a correction gives its page, what was told and the film told (#344)', () => {
    const told = { page: 'told', film: 'tt1', draft: { bruno: 'nota:9' } }
    expect(withCorrection('unknown', told)).toEqual({
      page: 'told',
      draft: { bruno: 'nota:9' },
      correcting: true,
      film: 'tt1',
      nothing: false,
    })
    // "Não vimos nada" told comes marked.
    expect(withCorrection('unknown', { ...told, film: null })).toMatchObject({
      film: undefined,
      nothing: true,
    })
  })

  it('a Feedback only Como foi wrote fills the form without correcting it (#1074)', () => {
    const told = {
      page: 'told',
      film: 'tt1',
      draft: { iara: { reaction: 'nota:8' } },
      partial: true as const,
    }
    expect(withCorrection('unknown', told)).toEqual({
      page: 'told',
      draft: { iara: { reaction: 'nota:8' } },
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

  describe('Dar notas is a state of the grid (#3174)', () => {
    const at = (href: string) =>
      exploreRouteSearch(
        Object.fromEntries(new URL(href, 'https://example.org').searchParams),
      )

    it.each([
      '/explorar',
      '/explorar?tipo=serie&q=cais&genero=Drama&visto=sim&ordem=nota',
      '/explorar?destaque=lancamentos&ordem=data&genero=Drama',
      '/explorar?destaque=chegou',
    ])('turning it on and off keeps the list of %s', (href) => {
      const on = at(rateHref(href))
      expect(on.avaliar).toBe(1)
      // The same read of the list, and the same address once it is off.
      expect(exploreList(on)).toEqual(exploreList(at(href)))
      expect(listHref(on)).toBe(href)
      expect(exploreHref(on)).toBe(rateHref(href))
    })

    it('says it first in the address', () => {
      expect(rateHref('/explorar')).toBe('/explorar?avaliar=1')
      expect(rateHref('/explorar?genero=Drama')).toBe(
        '/explorar?avaliar=1&genero=Drama',
      )
    })

    it('adds no filter of its own: only a Pessoa rated for starts at Não vi', () => {
      expect(exploreList(at('/explorar?avaliar=1'))).toEqual({})
      expect(ratingFilters({ pessoa: 'teo' }).visto).toBe('nao')
    })

    it('says what Pronto wrote beside the list, which does not read it', () => {
      const answered = at('/explorar?destaque=lancamentos&feito=2&vistos=1')
      expect(answered).toMatchObject({ feito: 2, vistos: 1 })
      expect(exploreList(answered)).toEqual({ destaque: 'lancamentos' })
      expect(exploreHref(answered)).toBe(
        '/explorar?destaque=lancamentos&feito=2&vistos=1',
      )
    })

    it('keeps the whole query of a Pessoa rated for', () => {
      const teo = at('/explorar?avaliar=1&pessoa=teo&todos=1')
      expect(exploreList(teo)).toEqual(teo)
      expect(exploreModeHref({ genero: 'Drama', pessoa: 'teo' })).toBe(
        '/explorar?genero=Drama',
      )
    })
  })

  describe('the default seen filter of a Pessoa rated for (#1977)', () => {
    it('keeps Não vi out of the address until it is taken away', () => {
      const implied = { pessoa: 'teo', genero: 'Drama' }
      expect(
        ratingChange({ genero: 'Drama', visto: 'nao', ordem: 'nota' }, implied),
      ).toEqual({ genero: 'Drama', ordem: 'nota', pessoa: 'teo' })
      const cleared = ratingChange({ genero: 'Drama' }, implied)
      expect(cleared).toEqual({ genero: 'Drama', todos: 1, pessoa: 'teo' })
      expect(ratingFilters(cleared).visto).toBeUndefined()
      expect(ratingChange({ visto: 'sim' }, implied)).toEqual({
        visto: 'sim',
        pessoa: 'teo',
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

  describe('parseSeen', () => {
    it('reads "Vi, sem nota", "reveria" and a Nota', () => {
      const mark = (rating: string) =>
        parseSeen({ film: 'tt9000101', rating, undo: [] })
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

    it('refuses a bad film and a bad undo token', () => {
      expect(parseSeen({ film: 'x', rating: 'sem', undo: [] })).toBeNull()
      expect(parseSeen({ undo: ['seen:a', 'outro:b'] })).toBeNull()
    })

    // Já vi, then her stars three times: Desfazer takes all four back.
    it('takes back every change of her stars', () => {
      const tokens = ['seen:a', 'seen:b', 'seen:c', 'seen:d']
      expect(parseSeen({ undo: tokens })).toEqual({ kind: 'undo', tokens })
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

  describe('Meu gosto’s parts (#926, #2985)', () => {
    it('opens on her taste, or the part the query names', () => {
      expect(myTasteTab({})).toBe('gosto')
      expect(myTasteTab({ aba: 'dados' })).toBe('dados')
      expect(myTasteTab({ aba: 'notas' })).toBe('notas')
      expect(myTasteTab({ aba: 'outra' })).toBe('gosto')
    })

    it('what she said is on her taste’s page, where its old links land (#2985)', () => {
      expect(myTasteTab({ aba: 'disse' })).toBe('gosto')
      expect(myTasteTab({ aba: 'afinar' })).toBe('gosto')
    })

    it('an old Avisos link lands on Conta, which holds them (#1364)', () => {
      expect(myTasteTab({ aba: 'avisos' })).toBe('conta')
      expect(myTasteTabParam('avisos')).toBe('conta')
      expect(myTasteTabParam('outra')).toBeUndefined()
    })

    it('comes back to the part of the form that posted', () => {
      expect(myTasteTab({ em: 'vetos', feito: 'gravado' })).toBe('gosto')
      expect(myTasteTab({ em: 'declarados', feito: 'gravado' })).toBe('gosto')
      expect(myTasteTab({ item: 'vetos:abc123' })).toBe('gosto')
      // A Nota taken out of the list of them.
      expect(myTasteTab({ em: 'vistos', feito: 'removido' })).toBe('notas')
      expect(myTasteTab({ em: 'nome', erro: 'nome-usado' })).toBe('conta')
      expect(myTasteTab({ em: 'cuidam' })).toBe('conta')
      expect(myTasteTab({ perfil: 'fechado' })).toBe('conta')
      expect(myTasteTab({ moderacao: 'desbloqueado' })).toBe('conta')
      expect(myTasteTab({ restaurar: 'abc' })).toBe('dados')
      expect(myTasteTab({ 'restauro-erro': 'falha' })).toBe('dados')
      expect(myTasteTab({ erro: 'meus-dados' })).toBe('dados')
      expect(myTasteTab({ programa: 'salvo' })).toBe('programas')
    })

    it('gives each part its address: Dados and Conta are pages (#1419)', () => {
      expect(myTastePath('gosto')).toBe('/meu-gosto')
      expect(myTastePath('notas')).toBe('/meu-gosto?aba=notas')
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

  // O que assistir?'s live count (#1634): the request as the Galeria counts the
  // Candidatos, and what it leaves out.

  describe('every tag asked', () => {
    it('counts and keeps "every one of these tags", which an edit of the Session posts back (#3843)', () => {
      const filters = { include: { tags: ['heist', 'love'] }, allTags: true }
      expect(countRequestOf({ filters }).request).toMatchObject(filters)

      const posted = requestGuideOf({ moods: [], filters })
      expect(posted).toMatchObject({
        'so-tags': ['heist', 'love'],
        'todas-tags': ['sim'],
      })
      const read = parseRestrictions(posted)
      expect(read).toMatchObject({ ok: { filters } })
      expect(read).not.toHaveProperty('ok.onlyTags')

      // Without the mark, one of them is enough, as ever.
      const { 'todas-tags': _, ...any } = posted
      expect(parseRestrictions(any)).toMatchObject({
        ok: { onlyTags: ['heist', 'love'] },
      })
    })

    it('shows each of them once in the form, and one taken out stops pulling (#3808)', () => {
      const asked = {
        moods: [],
        tags: ['heist', 'love', 'paris'],
        filters: { include: { tags: ['heist', 'love'] }, allTags: true },
      }
      const posted = requestGuideOf(asked)
      expect(posted).toMatchObject({
        tags: ['paris'],
        'so-tags': ['heist', 'love'],
      })
      expect(startingTags(asked, []).map(({ name }) => name)).toEqual(['paris'])

      const read = parseRestrictions({ ...posted, 'so-tags': ['heist'] })
      expect(read).toMatchObject({ ok: { tags: ['paris', 'heist'] } })
    })
  })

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
      expect(asked.narrowing).toEqual(['genero', 'limites', 'origem'])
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

  describe('countRequestOf of an Anime night (#3190)', () => {
    it('counts the anime of the kind asked, not the other', () => {
      const of = (kind?: 'show') => countRequestOf({ kind, anime: true })
      expect(of('show').request).toMatchObject({
        kind: 'anime',
        exclude: { kinds: ['film'] },
      })
      expect(of().request).toMatchObject({
        kind: 'anime',
        exclude: { kinds: ['show'] },
      })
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
  // engine: the Session page's input and the told Session a Feedback link finds.

  describe('the Sessions server functions', () => {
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
      const there = [{ owner: true }, { owner: false }]
      const seen = {
        open: false,
        chosen: { title: 'Fronteira' },
        attendees: there,
      }
      expect(toldSession(seen)).toEqual({ title: 'Fronteira', mine: true })
      expect(
        toldSession({ ...seen, chosen: null, attendees: [{ owner: false }] }),
      ).toEqual({ title: null, mine: false })
      expect(toldSession({ ...seen, open: true, chosen: null })).toBeUndefined()
      expect(toldSession('unknown')).toBeUndefined()
      expect(toldSession(null)).toBeUndefined()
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

  describe('what a part of a show asks (#4189)', () => {
    const asked = (fields: Record<string, string | string[]>) =>
      parseShowAction(
        showProgressForm({
          pessoa: 'iara',
          serie: 'tt1',
          episodio: ['tt11', 'tt12'],
          ...fields,
        }),
      )
    const part = { person: 'iara', show: 'tt1', episodes: ['tt11', 'tt12'] }

    it('marks its episodes, or gives it a Nota or takes it out', () => {
      expect(asked({ acao: 'parte' })).toEqual({ kind: 'markPart', ...part })
      const rate = { acao: 'nota-da-parte' }
      expect(asked({ ...rate, nota: '9' })).toEqual({
        kind: 'ratePart',
        rating: 9,
        ...part,
      })
      expect(asked(rate)).toEqual({ kind: 'ratePart', rating: null, ...part })
    })

    it('refuses a Nota out of the scale, and what names no episode', () => {
      expect(asked({ acao: 'nota-da-parte', nota: '11' })).toBeNull()
      expect(asked({ acao: 'parte', episodio: ['T1E1'] })).toBeNull()
      expect(asked({ acao: 'parte', episodio: [] })).toBeNull()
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
        { kind: 'rated', show: 'tt1' },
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
        'watches:ana.semana-2026-11-16',
        'watches:ana.import-letterboxd-2026-11-16',
      ])
        expect(
          parseReactionForm(
            reactionFormForm({ acao: 'curtir', alvo, voltar: day }),
          ),
        ).toEqual({ kind: 'heart', target: alvo, back: day })
      for (const alvo of [
        'imports:ana',
        'imports:ana.letterboxd.12-03-2023',
        'watches:ana',
        'watches:ana.semana-16-11-2026',
      ])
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
