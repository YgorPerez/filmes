import { expect, it, describe } from 'vite-plus/test'
import { feedbackDraftFor, withCorrection } from './feedback'
import { rateModeInput, programsInput } from '#/content/taste-inputs'
import {
  parseRatingMode,
  ratingModeHref,
  ratingModeSearch,
} from './gallery-search'
import { markSeenInput } from './catalog-mutations'
import { parseSeen } from './gallery-seen'
import { requestInput } from '#/content/session-mutations'
import { parseProgramAction, programSaveAsked } from './list-filter-params'
import {
  movedPart,
  myTastePath,
  myTasteTab,
  myTasteTabParam,
} from './my-taste-tabs'
import {
  noteToken,
  ownerView,
  pathSlug,
  requireAdmin,
  requireOwner,
} from './owner'
import { childLimitOf, plainWarnings } from './plain-warning'
import { countRequestOf } from './session-request'
import {
  draftFor,
  listedSessions,
  sessionPageInput,
  surpriseInput,
  surpriseParam,
  toldSession,
} from './sessions'
import { showActionInput } from '#/content/catalog-mutations'
import {
  parseShowMarking,
  readShowDone,
  showDoneQuery,
  showSearch,
  type ShowDone,
} from './show-progress'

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
    expect(ratingModeSearch({ pessoa: 'Não É Slug', erro: 'xpto' })).toEqual({})
  })

  it('keeps the Sagas shelf (#1508), which the browse never reads', () => {
    const search = ratingModeSearch({ sagas: 'sim', pessoa: 'teo', q: 'cais' })
    expect(search).toEqual({ sagas: 'sim', pessoa: 'teo', q: 'cais' })
    expect(ratingModeSearch({ sagas: 'nao' })).toEqual({})
    expect(ratingModeHref({ pessoa: 'teo', sagas: 'sim' })).toBe(
      '/galeria/avaliar?pessoa=teo&sagas=sim',
    )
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
    expect(myTasteTab({ stremio: 'conectado' })).toBe('dados')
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
    expect(movedPart('?restauro=feito')).toBe('/meu-gosto/dados?restauro=feito')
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
    expect(listedSessions(SESSIONS, true)?.map((s) => s.id)).toEqual(['aberta'])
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
    expect(toldSession(SESSIONS, 'nada')).toEqual({ title: null, mine: false })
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
      showSearch({ serie: 'tt1', resultado: 'marcado', marcados: 'tt11,tt12' }),
    ).toEqual({ serie: 'tt1', resultado: 'marcado', marcados: 'tt11,tt12' })
    expect(
      showSearch({ serie: 'Vila', resultado: 'talvez', marcados: 'T1E1' }),
    ).toEqual({ serie: undefined, resultado: undefined, marcados: undefined })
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
