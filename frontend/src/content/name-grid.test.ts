import type { NameFilm, NamePage } from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import { nameTitles } from './name-grid'

const film = (id: string, year: number | null, votes: number) =>
  ({ id, title: id, year, votes }) as NameFilm

const page = {
  roles: [
    { role: 'director', films: [film('tt3', 2010, 5), film('tt1', null, 90)] },
    {
      role: 'cast',
      films: [
        film('tt5', 2010, 5),
        film('tt2', 2020, 1),
        film('tt3', 2010, 5),
        film('tt6', null, 90),
        film('tt4', 2010, 8),
      ],
    },
  ],
} as unknown as NamePage

const ids = (search?: Parameters<typeof nameTitles>[1]) =>
  nameTitles(page, search).map((one) => one.id)

it('shows each title once, the newest first and those without a year last', () => {
  expect(ids()).toEqual(['tt2', 'tt4', 'tt3', 'tt5', 'tt1', 'tt6'])
})

it('shows the titles of the roles that are on', () => {
  expect(ids({ papel: 'direcao' })).toEqual(['tt3', 'tt1'])
})

it('puts the most voted first, and the newest first among equals', () => {
  expect(ids({ ordem: 'votos' })).toEqual([
    'tt1',
    'tt6',
    'tt4',
    'tt3',
    'tt5',
    'tt2',
  ])
})
