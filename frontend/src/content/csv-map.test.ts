import { describe, expect, it } from 'vite-plus/test'
import {
  csvColumnsOf,
  csvMappingOf,
  csvPreviewRequest,
  csvTextOf,
  guessColumn,
  refusedForm,
} from './import-action'
import { dropped, listDone, listRefusal, reorderFilms } from './household-form'
import { listEdit, editOf } from './list-mutations'
import {
  moderationActionInput,
  reactionsInput,
} from '#/content/social-mutations'
import { FLAG_REASONS as ENGINE_REASONS } from '@filmes/engine'
import {
  FLAG_REASONS,
  moderationBack,
  moderationSearch,
  parseModeration,
  profilePath,
} from './moderation-form'
import { input } from './mutation-call'
import {
  commentParam,
  diaryEntryPath,
  isReactionAnswer,
  parseReactionForm,
  reactionsHref,
  watchedPath,
} from './reaction-form'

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
    ).toMatchObject({ kind: 'seen', rating: 'n', scale: 100 })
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
        moderationFormForm({ acao: 'denunciar', alvo: 'beto', motivo: 'spam' }),
      ),
    ).toBeUndefined()
  })

  it('read a block, an unblock and the admins’ three answers', () => {
    expect(
      parseModeration(moderationFormForm({ acao: 'bloquear', perfil: 'beto' })),
    ).toEqual({ kind: 'block', handle: 'beto' })
    expect(
      parseModeration(
        moderationFormForm({ acao: 'desbloquear', perfil: 'beto' }),
      ),
    ).toEqual({ kind: 'unblock', handle: 'beto' })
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
    ).toEqual({ kind: 'profile-hide', id: '000001' })
    expect(
      parseModeration(moderationFormForm({ acao: 'manter', denuncia: '../x' })),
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
      expect(moderationBack(moderationFormForm({ voltar }))).toBe('/meu-gosto')
    expect(moderationBack(moderationFormForm({}))).toBe('/meu-gosto')
  })

  it('keep only a notice or a reason the pages know', () => {
    expect(
      moderationSearch({ moderacao: 'bloqueado', 'moderacao-erro': 'texto' }),
    ).toEqual({ moderacao: 'bloqueado', 'moderacao-erro': 'texto' })
    expect(moderationSearch({ moderacao: '<b>', 'moderacao-erro': 3 })).toEqual(
      { moderacao: undefined, 'moderacao-erro': undefined },
    )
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
        reactionFormForm({ acao: 'curtir', alvo: 'list:00ab12', voltar: back }),
      ),
    ).toEqual({ kind: 'heart', target: 'list:00ab12', back })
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
    ).toBe('/u/ana/diario/1?reacao=pedido&comentario=2026-11-20-1#comentarios')
    expect(diaryEntryPath('ana', '2026-11-20-1')).toBe(
      '/u/ana/diario/2026-11-20-1',
    )
    expect(isReactionAnswer('apagado')).toBe(true)
    expect(isReactionAnswer('x')).toBe(false)
    expect(commentParam('2026-11-20-1')).toBe('2026-11-20-1')
    expect(commentParam('../x')).toBeUndefined()
  })
})
