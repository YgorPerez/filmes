import assert from 'node:assert/strict'
import { test } from 'node:test'
import { UNSEEN_SHOWN } from './ask-fields.ts'
import { kindLine } from './ask-words.ts'
import {
  askedKind,
  askGroups,
  draftOf,
  flipped,
  guideFields,
  isOn,
  pressed,
  pressMood,
  pressSeed,
  saidOf,
  similarDraft,
  similarOf,
  withOnlyMoods,
  withoutTaste,
  withStep,
  type RequestGuide,
} from './request-guide.ts'

const browse = (id: string, label: string) => [{ id, label, count: 1 }]
const steps = ['muito', 'pouco', 'tanto faz', 'mais', 'só'].map((label) => ({
  label,
}))

const GUIDE: RequestGuide = {
  lists: {
    genres: browse('Comedy', 'Comédia'),
    moods: ['leve', 'tenso'],
    countries: browse('Q155', 'Brasil'),
    languages: browse('Q5146', 'português'),
    services: [{ id: 8, name: 'Netflix' }],
    awards: browse('Q102427', 'Oscar'),
    curatedLists: browse('Q1', 'Lista'),
    tags: [{ name: 'praia', label: null }],
  },
  moods: ['leve', 'tenso', 'ação'],
  sliders: [
    { name: 'ritmo', label: 'Ritmo', defaultStep: 3, steps },
    { name: 'era', label: 'Época', defaultStep: 3, steps },
  ],
}
const NONE = { filters: {}, found: [] }

void test('the current request fills the screen by name, and goes back as it came (#2980)', () => {
  const fields = {
    climas: ['leve'],
    'sem-climas': ['tenso'],
    duracao: ['155'],
    'sem-genero': ['Comedy'],
    com: ['Q36970'],
    parecido: ['tt0140888', 'tt0317248'],
    servico: ['8'],
    'nota-minima': ['7'],
    // A comma of hers is no list.
    gatilhos: ['a dog dies, jump scares'],
    'painel-ritmo': ['1'],
  }
  const draft = draftOf({
    version: 2,
    fields,
    labels: { Q36970: 'Fernanda Montenegro', tt0140888: 'Central do Brasil' },
  })
  assert.deepEqual(guideFields(draft), {
    ...fields,
    parecido: ['tt0140888,tt0317248'],
    'so-o-que-temos': ['sim'],
  })
  const { request } = saidOf(GUIDE, draft, '')
  assert.ok(request.includes('sem Comédia'))
  assert.ok(request.includes('Fernanda Montenegro'))
  assert.ok(request.includes('Muito'))
})

void test('each row says what it holds, and Só o que ninguém viu is on until she takes it off (#3192)', () => {
  assert.deepEqual(saidOf(GUIDE, NONE, '').rows, {
    limites: 'ninguém viu',
    origem: null,
    tags: null,
    ajuste: null,
    frase: null,
  })
  assert.deepEqual(saidOf(GUIDE, NONE, '').request, [])
  const filters = flipped({ 'sem-lento': 'sim', tags: 'praia' }, UNSEEN_SHOWN)
  assert.equal(isOn(filters, UNSEEN_SHOWN), false)
  const { rows } = saidOf(GUIDE, { filters, found: [] }, 'algo leve')
  assert.equal(rows.limites, 'já vistos também · nada lento')
  assert.equal(rows.tags, 'praia')
  assert.equal(rows.frase, '“algo leve”')
})

void test('a Clima pulls, then is out, then neither; Só esses climas keeps the ones that pull', () => {
  const one = pressMood(GUIDE, {}, 'leve')
  assert.deepEqual(one, { climas: 'leve' })
  const only = pressMood(GUIDE, withOnlyMoods(one, true), 'ação')
  assert.deepEqual(only, { climas: 'leve,ação', 'so-climas': 'leve,ação' })
  assert.deepEqual(withOnlyMoods(only, false), { climas: 'leve,ação' })
  const out = pressMood(GUIDE, one, 'leve')
  assert.deepEqual(out, { 'sem-climas': 'leve' })
  assert.deepEqual(pressMood(GUIDE, out, 'leve'), {})
  // The lists do not have it: nothing could take it out.
  assert.deepEqual(pressMood(GUIDE, { climas: 'ação' }, 'ação'), {})
})

void test('the offers stay with the services of the request, and Só o que temos off sends none', () => {
  const { genres, offers, services } = askGroups(GUIDE)
  let filters = pressed({}, services, '8')
  filters = pressed(filters, offers, 'aluguel')
  filters = pressed(filters, genres, 'Comedy')
  assert.deepEqual(filters, {
    streaming: '8',
    oferta: 'aluguel',
    genero: 'Comedy',
  })
  const ours = { servico: '8', 'so-o-que-temos': 'sim' }
  const off = flipped(ours, 'so-o-que-temos')
  assert.deepEqual(guideFields({ filters: off, found: [] }), {})
})

void test('a pick with no title yet is counted, never said by its code (#3759)', () => {
  const said = (parecido: string) =>
    saidOf(
      GUIDE,
      { filters: { parecido }, found: [{ value: 'tt1', label: 'Dark' }] },
      '',
    ).request
  assert.deepEqual(said('tt1,tt2'), ['parecidos com Dark e 1 título'])
  assert.deepEqual(said('tt2,tt3'), ['parecidos com 2 títulos'])
  const [pick] = similarOf({ filters: { parecido: 'tt2' }, found: [] })
  assert.equal(pick?.label, undefined)
})

void test('a pick keeps the cover of where it came from (#3759)', () => {
  const dark = { id: 'tt1', label: 'Dark', poster: 'dark.jpg' }
  const page = { id: 'tt1', title: 'Dark', poster: 'dark.jpg' }
  const session = {
    version: 1,
    fields: { parecido: ['tt1'] },
    labels: { tt1: 'Dark' },
    posters: { tt1: 'dark.jpg' },
  }
  for (const draft of [
    pressSeed(NONE, dark),
    similarDraft(page),
    draftOf(session),
  ])
    assert.deepEqual(similarOf(draft), [dark])
})

void test('Parecido com takes films up to its limit, and names them', () => {
  const film = (id: string) => ({ id, label: 'Filme ' + id })
  let draft = pressSeed(NONE, film('tt1'), 2)
  draft = pressSeed(draft, film('tt2'), 2)
  assert.equal(pressSeed(draft, film('tt3'), 2).filters.parecido, 'tt1,tt2')
  assert.deepEqual(saidOf(GUIDE, draft, '').request, [
    'parecidos com Filme tt1 e Filme tt2',
  ])
  assert.equal(pressSeed(draft, film('tt1'), 2).filters.parecido, 'tt2')
})

void test('the default step and the Regra of who left are no part of the request', () => {
  const [ritmo] = GUIDE.sliders
  const moved = withStep({}, ritmo!, 5)
  assert.deepEqual(moved, { 'painel-ritmo': '5' })
  assert.deepEqual(withStep(moved, ritmo!, 3), {})
  const taste = { regra: 'de:iara' }
  assert.deepEqual(guideFields({ filters: taste, found: [] }), {
    regra: ['de'],
    de: ['iara'],
  })
  assert.deepEqual(withoutTaste(taste, 'iara'), {})
  assert.deepEqual(withoutTaste(taste, 'ana'), taste)
})

void test('a Nova Sessão parecida asks for more like the title, of its kind', () => {
  const asked = (title: Parameters<typeof similarDraft>[0]) =>
    guideFields(similarDraft(title))
  assert.deepEqual(asked({ id: 'tt1', title: 'Cais', kind: 'film' }), {
    parecido: ['tt1'],
  })
  assert.deepEqual(asked({ id: 'tt2', title: 'Vila', kind: 'show' }), {
    parecido: ['tt2'],
    tipo: ['serie'],
  })
  const anime = { id: 'tt3', title: 'Lanterna', anime: true }
  assert.deepEqual(asked({ ...anime, kind: 'film' }), {
    parecido: ['tt3'],
    tipo: ['anime'],
    anime: ['filme'],
  })
})

void test('Editar o pedido says the kind of the open Sessão (#3190)', () => {
  const said = (fields: Record<string, string[]>) =>
    kindLine(askedKind(draftOf({ version: 1, fields, labels: {} }).filters))
  assert.equal(said({}), 'Filme')
  assert.equal(said({ tipo: ['serie'] }), 'Série')
  assert.equal(said({ tipo: ['anime'], anime: ['serie'] }), 'Anime, série')
  assert.equal(said({ tipo: ['anime'], anime: ['filme'] }), 'Anime, filme')
})
