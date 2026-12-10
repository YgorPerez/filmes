// The Descoberta said in films of the list (#1424), and the duration typed
// as the chips say it.
import { expect, it } from 'vite-plus/test'
import { DISCOVERY, POPULARITY } from './dj-panel.fixture'
import { listSizeOf, withListSize } from './discovery-steps'
import { minutesOf } from './preset-summary'

const labels = (size: number) =>
  withListSize([DISCOVERY], size)[0]?.steps.map((step) => step.label)

it('says the Apostas of each step in films of the list asked', () => {
  expect(labels(5)).toEqual([
    'só o conhecido',
    'Arriscar: 1 de 5 filmes',
    'Arriscar: 1 de 5 filmes',
    'Arriscar: 2 de 5 filmes',
    'Arriscar: 3 de 5 filmes',
  ])
  expect(labels(10)?.[3]).toBe('Arriscar: 4 de 10 filmes')
  // The default step keeps the one Aposta of always.
  expect(labels(10)?.[2]).toBe('Arriscar: 1 de 10 filmes')
  expect(withListSize([POPULARITY], 5)[0]).toBe(POPULARITY)
})

it('reads the list size from the form, or the default', () => {
  const data = new FormData()
  expect(listSizeOf(null)).toBe(5)
  data.set('quantos', '')
  expect(listSizeOf(data)).toBe(5)
  data.set('quantos', '8')
  expect(listSizeOf(data)).toBe(8)
})

it('reads a time typed as the chips say it, or as minutes', () => {
  expect(minutesOf('1h40')).toBe(100)
  expect(minutesOf(' 1 h 40 min')).toBe(100)
  expect(minutesOf('2h')).toBe(120)
  expect(minutesOf('1:30')).toBe(90)
  expect(minutesOf('100')).toBe(100)
  expect(minutesOf('45min')).toBe(45)
  expect(minutesOf('muito')).toBeNull()
})
