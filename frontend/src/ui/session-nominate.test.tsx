// @vitest-environment happy-dom
// The Cartaz's Indicação sheet (#935): the search as she types, Indicar
// on each film, the engine's refusal in the sheet, and the film that went
// in closing it with the reply.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import type { NominateAnswer } from '#/content/gallery-nominate'
import type { SearchAnswer } from './kit/film-search'
import { nominationReply } from './gallery-nominate'
import { NOMINATE } from './nominate.copy'
import { NominateSheet } from './session-nominate'

afterEach(cleanup)

// An IMDb id is searched at once, with no wait after the last key.
const ID = 'tt9000301'
const FILM = {
  id: ID,
  title: 'Cais 3',
  year: 2019,
  votes: 4000,
  rating: 7.4,
  directors: [],
  originalTitle: null,
  exact: true,
}
const found = (films: unknown[]): SearchAnswer =>
  ({
    query: ID,
    found: { query: ID, films, people: [], genres: [], series: [], shows: [] },
  }) as never

const sheet = (
  answer: SearchAnswer | null,
  send: (form: FormData) => Promise<NominateAnswer>,
  check: (films: readonly string[]) => Promise<Record<string, string>> = () =>
    Promise.resolve({}),
) => {
  const onClose = vi.fn<() => void>()
  const onDone = vi.fn<(reply: string) => void>()
  render(
    <NominateSheet
      session="s1"
      onClose={onClose}
      onDone={onDone}
      send={send}
      search={() => Promise.resolve(answer)}
      check={check}
    />,
  )
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ID } })
  return { onClose, onDone }
}

it('posts the film with the Session and closes with the reply', async () => {
  const sent: Record<string, FormDataEntryValue>[] = []
  const { onDone } = sheet(found([FILM]), (form) => {
    sent.push(Object.fromEntries(form))
    return Promise.resolve({ nominated: 'entrou' })
  })
  fireEvent.click(
    await screen.findByRole('button', {
      name: NOMINATE.buttonName('Cais 3', false),
    }),
  )
  await waitFor(() =>
    expect(onDone).toHaveBeenCalledWith(
      nominationReply('Cais 3', { nominated: 'entrou' }),
    ),
  )
  expect(sent).toEqual([{ sessao: 's1', filme: ID }])
})

it('keeps the refusal in the sheet', async () => {
  const { onDone } = sheet(found([FILM]), () =>
    Promise.resolve({ refused: 'Cais 3: Veto de Iara a terror' }),
  )
  fireEvent.click(
    await screen.findByRole('button', {
      name: NOMINATE.buttonName('Cais 3', false),
    }),
  )
  expect(
    await screen.findByText(
      nominationReply('Cais 3', { refused: 'Cais 3: Veto de Iara a terror' }),
    ),
  ).toBeTruthy()
  expect(onDone).not.toHaveBeenCalled()
})

it('marks the film that would not enter, and its Indicar is off (#1077)', async () => {
  const asked: (readonly string[])[] = []
  sheet(
    found([FILM]),
    () => Promise.reject(new Error('unused')),
    (films) => {
      asked.push(films)
      return Promise.resolve({ [ID]: 'Veto de Iara a terror' })
    },
  )
  expect(await screen.findByText('Veto de Iara a terror')).toBeTruthy()
  const button = screen.getByRole('button', {
    name: NOMINATE.buttonName('Cais 3', true),
  }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  expect(button.textContent).toBe('Não entra')
  expect(asked).toEqual([[ID]])
})

it('says when nothing was found, and when the search is unavailable', async () => {
  sheet(found([]), () => Promise.reject(new Error('unused')))
  expect(await screen.findByText(NOMINATE.none)).toBeTruthy()
  cleanup()

  sheet({ query: ID, refused: 'indisponivel' } as never, () =>
    Promise.reject(new Error('unused')),
  )
  expect(await screen.findByText(NOMINATE.unavailable)).toBeTruthy()
  cleanup()

  sheet({ query: ID, refused: 'curta' } as never, () =>
    Promise.reject(new Error('unused')),
  )
  expect(await screen.findByText(NOMINATE.short)).toBeTruthy()
})

it('closes on Fechar', () => {
  const { onClose } = sheet(null, () => Promise.reject(new Error('unused')))
  fireEvent.click(screen.getByRole('button', { name: NOMINATE.close }))
  expect(onClose).toHaveBeenCalled()
})
