import { makeEngine } from '@filmes/engine'
import type { CinemaSchedule } from '@filmes/finder/cinema-schedules'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { measureQueries } from '../../../packages/engine/test/measure-queries.ts'
import { cinemaTitles } from './cinema-matches'
import * as engines from './engine'

beforeEach(() => {
  const engine = makeEngine(useFixture().vars)
  const spy = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  onTestFinished(async () => {
    spy.mockRestore()
    await engine.dispose()
  })
})

const mooca = {
  id: 'mooca',
  name: 'Cinema',
  url: 'https://cinema.example',
} as const

type Listed = [title: string, originalTitle?: string, preSale?: boolean]

const schedule = (...films: Listed[]): CinemaSchedule[] => [
  {
    cinema: mooca,
    days: ['2026-11-20'],
    failedDays: [],
    unavailable: false,
    showtimes: films.map(([title, originalTitle, preSale], index) => ({
      id: String(index),
      cinema: mooca,
      title,
      originalTitle: originalTitle ?? null,
      day: '2026-11-20',
      time: '21:30',
      room: 'Sala 1',
      features: [],
      price: null,
      checkout: null,
      preSale: preSale ?? false,
    })),
  },
]

test('joins the spellings of one film and leaves out what it cannot verify', async () => {
  const listed = schedule(
    ['O Farol de Areia'],
    ['O FAROL DE AREIA', 'O Farol de Areia'],
    ['Maré Baixa', 'Another Film'],
    ['Farol'],
    ['A'],
    ['Cidade de Vidro', undefined, true],
  )

  expect(await cinemaTitles(listed, 'all')).toEqual(
    new Map([
      ['tt9000101', ['O Farol de Areia', 'O FAROL DE AREIA']],
      ['tt9000103', ['Cidade de Vidro']],
    ]),
  )
  expect([...(await cinemaTitles(listed, 'current')).keys()]).toEqual([
    'tt9000101',
  ])
})

test('the next page reads nothing while the titles and the Catálogo are the same (#5154)', async () => {
  const listed = schedule(['As Horas Lentas'], ['Sal e Ferrugem'])
  const read = () => cinemaTitles(listed, 'all')

  const counts = await measureQueries(read, read)

  expect(counts.filmesQueries).toBe(0)
})
