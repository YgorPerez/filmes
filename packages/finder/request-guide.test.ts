import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ASK_GROUPS } from './ask-words.ts'
import {
  askGroups,
  groupLine,
  moreCount,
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
    [...ASK_GROUPS],
  )
  const onScreen = ['tipo', 'climas', 'duracao']
  assert.deepEqual(
    [...keys(groups), ...onScreen].sort(),
    requestGroups(GUIDE, PEOPLE)
      .map((g) => g.key)
      .sort(),
  )
  const held = (key: string) =>
    groups.find((g) => g.fields.some((f) => f.key === key))?.key
  assert.equal(held('desde'), 'genero')
  assert.equal(held('streaming'), 'onde')
  assert.equal(held('com'), 'parecido')
  assert.equal(held('premio'), 'origem')
  assert.equal(held('painel-ritmo'), 'painel')
})

void test('Editar o pedido keeps the Clima and the time, and leaves out what an open Sessão cannot change', () => {
  const editing = keys(askGroups(GUIDE, [], true))
  assert.ok(editing.includes('climas') && editing.includes('duracao'))
  assert.ok(!editing.includes('tipo') && !editing.includes('regra'))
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
