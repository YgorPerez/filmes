import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kindLine } from './ask-words.ts'
import {
  askGroups,
  askedKind,
  groupLine,
  guideFields,
  similarPicks,
  moreCount,
  picksOf,
  requestGroups,
  type RequestGuide,
} from './request-guide.ts'

const one = (value: string, label = value) => [{ value, label }]
const browse = (id: string, label: string) => [{ id, label, count: 1 }]

const GUIDE: RequestGuide = {
  lists: {
    genres: browse('Comedy', 'Comédia'),
    moods: ['leve'],
    countries: browse('Q155', 'Brasil'),
    languages: browse('Q5146', 'português'),
    services: [{ id: 8, name: 'Netflix' }],
    awards: browse('Q102427', 'Oscar'),
    curatedLists: browse('Q1', 'Lista'),
    tags: [{ name: 'praia', label: null }],
  },
  moods: ['leve', 'tenso'],
  sliders: [
    { name: 'ritmo', label: 'Ritmo', defaultStep: 3, steps: [{ label: 'x' }] },
  ],
}
const PEOPLE = [{ value: 'iara', label: 'Iara' }]
const keys = (groups: ReturnType<typeof askGroups>) =>
  groups.flatMap((g) => g.fields.map((f) => f.key))

void test('Mais ajustes holds every field the screen does not ask, each once, in the groups of the site (#2956)', () => {
  const groups = askGroups(GUIDE, PEOPLE)
  assert.deepEqual(
    groups.map((g) => g.key),
    ['parecido', 'genero', 'onde', 'limites', 'origem', 'tags', 'ajuste'],
  )
  const onScreen = ['tipo', 'anime', 'climas', 'duracao']
  assert.deepEqual(
    [...keys(groups), ...onScreen].sort(),
    requestGroups(GUIDE, PEOPLE)
      .map((g) => g.key)
      .sort(),
  )
  const held = (key: string) =>
    groups.find((g) => g.fields.some((f) => f.key === key))?.key
  assert.equal(held('genero'), 'genero')
  assert.equal(held('decada'), 'origem')
  assert.equal(held('desde'), 'origem')
  assert.equal(held('streaming'), 'onde')
  assert.equal(held('com'), 'parecido')
  assert.equal(held('premio'), 'origem')
  assert.equal(held('painel-ritmo'), 'ajuste')
  assert.equal(held('quantos'), 'ajuste')
})

void test('Editar o pedido leaves out the Regra, which an open Sessão keeps', () => {
  const editing = keys(askGroups(GUIDE, PEOPLE, true))
  const asking = keys(askGroups(GUIDE, PEOPLE))
  assert.deepEqual(
    asking.filter((key) => !editing.includes(key)),
    ['regra'],
  )
})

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
    'painel-ritmo': ['1'],
  }
  const picks = picksOf(GUIDE, {
    version: 2,
    fields,
    labels: { Q36970: 'Fernanda Montenegro', tt0140888: 'Central do Brasil' },
  })
  assert.equal(picks['sem-genero']?.[0]?.label, 'Comédia')
  assert.equal(picks.com?.[0]?.label, 'Fernanda Montenegro')
  assert.equal(picks.parecido?.[0]?.label, 'Central do Brasil')
  assert.deepEqual(guideFields(picks), {
    ...fields,
    parecido: ['tt0140888,tt0317248'],
    'so-o-que-temos': ['sim'],
  })
})

void test('Mais ajustes counts what is set in it, never what the screen shows', () => {
  const groups = askGroups(GUIDE, PEOPLE)
  const picks = {
    climas: one('leve'),
    'sem-climas': one('tenso'),
    duracao: one('120'),
    genero: one('Comedy', 'Comédia'),
    'sem-genero': one('Horror', 'Terror'),
    'sem-lento': one('sim', 'Sim'),
    quantos: [],
  }
  assert.equal(moreCount(groups, picks), 3)
  const genre = groups.flatMap((g) => g.fields).find((f) => f.key === 'genero')!
  assert.equal(groupLine(genre, picks), 'Comédia · sem Terror')
  assert.equal(groupLine(genre, {}), null)
})

void test('a Nova Sessão parecida asks for more like the title, of its kind', () => {
  assert.deepEqual(
    guideFields(similarPicks({ id: 'tt1', title: 'Cais', kind: 'film' })),
    { parecido: ['tt1'] },
  )
  assert.deepEqual(
    guideFields(similarPicks({ id: 'tt2', title: 'Vila', kind: 'show' })),
    { parecido: ['tt2'], tipo: ['serie'] },
  )
  const anime = { id: 'tt3', title: 'Lanterna', anime: true }
  assert.deepEqual(guideFields(similarPicks({ ...anime, kind: 'film' })), {
    parecido: ['tt3'],
    tipo: ['anime'],
    anime: ['filme'],
  })
  assert.deepEqual(guideFields(similarPicks({ ...anime, kind: 'show' })), {
    parecido: ['tt3'],
    tipo: ['anime'],
    anime: ['serie'],
  })
})

void test('Editar o pedido says the kind of the open Sessão (#3190)', () => {
  const said = (fields: Record<string, string[]>) =>
    kindLine(askedKind(picksOf(GUIDE, { version: 1, fields, labels: {} })))
  assert.equal(said({}), 'Filme')
  assert.equal(said({ tipo: ['serie'] }), 'Série')
  assert.equal(said({ tipo: ['anime'], anime: ['serie'] }), 'Anime, série')
  assert.equal(said({ tipo: ['anime'], anime: ['filme'] }), 'Anime, filme')
})
