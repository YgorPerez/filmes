import { expect, it } from 'vite-plus/test'
import { input } from './mutation-input'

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
