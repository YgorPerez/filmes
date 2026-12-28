// @vitest-environment happy-dom
// "Quem vai assistir?" of a Casa's browser asks for the Início of the group on it ahead of Continuar (#4902): when,
// how many times and for whom. The server is a `fetch` of the test's, over a clock it moves.
import {
  forgetLastViewers,
  WebProfilePicker,
} from '@filmes/finder/web-discovery'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { Button } from './ds/button'

let asked: unknown[]

beforeEach(() => {
  vi.useFakeTimers()
  forgetLastViewers()
  asked = []
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    asked.push([url, JSON.parse(init.body)])
    throw new TypeError('Failed to fetch')
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const FACES = [
  { person: 'bruno', name: 'Bruno' },
  { person: 'teo', name: 'Teo' },
  { person: 'caio', name: 'Caio' },
  { person: 'iara', name: 'Iara', locked: true },
]
const open = () =>
  render(
    <WebProfilePicker
      household="casa-do-bruno"
      profiles={FACES}
      group
      Button={Button}
      tile=""
      tileLink=""
      avatar={() => null}
    >
      {null}
    </WebProfilePicker>,
  )
const tap = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }))
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const ahead = (...attendees: string[]) => [
  '/api/casa/preparar',
  { attendees, chooser: attendees[0] },
]

it('asks once for a group put together quickly, and again only when it changes', async () => {
  open()
  tap('Bruno')
  await pass(1000)
  expect(asked).toEqual([])

  tap('Teo')
  await pass(200)
  tap('Caio')
  await pass(200)
  expect(asked).toEqual([])
  await pass(1000)
  expect(asked).toEqual([ahead('bruno', 'teo', 'caio')])

  tap('Caio')
  await pass(1000)
  expect(asked.slice(1)).toEqual([ahead('bruno', 'teo')])
})

it('asks for nothing with a PIN due, nor once she went on', async () => {
  const { container } = open()
  tap('Bruno')
  tap('Iara')
  await pass(1000)
  tap('Iara')
  tap('Teo')
  const form = container.querySelector('form')!
  form.addEventListener('submit', (event) => event.preventDefault())
  fireEvent.submit(form)
  await pass(1000)
  expect(asked).toEqual([])
})
