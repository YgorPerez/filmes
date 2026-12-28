import type { Meta, StoryObj } from '@storybook/react-vite'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import type { CrewSection } from '@filmes/finder/full-crew'
import { expect, waitFor, within } from 'storybook/test'
import { MANY_CREW } from '../../../../packages/finder/story-crew'
import { FilmScreen } from '../film-screen'
import { fullCrewQuery } from '../full-crew-query'
import { onScreen } from './screen.fixture'
import { FILM_PAGE } from './title-samples.fixture'

// "Ver toda a equipe" (#3814), from the Ficha técnica of `/filme/$id`: the sheet with everyone who worked on the film.

export default {
  title: 'Screens/Equipe',
  component: FilmScreen,
  ...onScreen('/filme/tt9000101'),
  args: {
    page: FILM_PAGE,
    view: null,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
  },
} satisfies Meta<typeof FilmScreen>

type Story = StoryObj<typeof FilmScreen>

/** A decorator: the crew is read already. */
const withCrew = (crew: readonly CrewSection[]) =>
  function Crew(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(fullCrewQuery(FILM_PAGE.id).queryKey, [...crew]),
    )
    return <Story />
  }

type Play = Parameters<NonNullable<Story['play']>>[0]

/** Opens the list by the keyboard: its button, and the sheet. */
async function opened({ canvas, userEvent }: Play) {
  const button = canvas.getByRole('button', { name: 'Ver toda a equipe' })
  button.focus()
  await userEvent.keyboard('{Enter}')
  const sheet = await within(document.body).findByRole('dialog', {
    name: 'Toda a equipe',
  })
  return { button, sheet: within(sheet) }
}

/** More than a hundred people, by department: the portraits, then who has no
 * photo, with a link where she has a page, and the focus back on the button
 * after. */
export const Equipe: Story = {
  decorators: [withCrew(MANY_CREW)],
  play: async (play) => {
    const { button, sheet } = await opened(play)
    const [director, other] = sheet.getAllByText('Helena Prates')
    const link = director!.closest('a')!
    await expect(link).toHaveAttribute('href', '/nome/Q9000001')
    await expect(link.querySelector('img')).toHaveAttribute('loading', 'lazy')
    await expect(sheet.getByText('Direção, Roteiro, Produção')).toBeVisible()
    // The other of the same name is not her, and has no photo: her name alone.
    await expect(other!.closest('a')).toBeNull()
    await expect(sheet.queryByText('CQ')).toBeNull()
    await expect(
      sheet.getByText('Caio Quadros').getBoundingClientRect().top,
    ).toBeGreaterThan(link.getBoundingClientRect().bottom)
    await expect(sheet.getAllByRole('listitem').length).toBeGreaterThan(100)
    await play.userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    await waitFor(() => expect(button).toHaveFocus())
  },
}

/** A chip leads to its department, and scrolling marks the current one. */
export const Departamentos: Story = {
  decorators: [withCrew(MANY_CREW)],
  play: async (play) => {
    const { sheet } = await opened(play)
    const chip = (name: string) => sheet.getByRole('button', { name })
    const marked = (name: string) =>
      waitFor(() =>
        expect(
          sheet
            .getAllByRole('button')
            .filter((each) => each.ariaPressed === 'true')
            .map((each) => each.textContent),
        ).toEqual([name]),
      )
    const body = chip('Direção').closest<HTMLElement>('[data-sheet-body]')!
    /** How far under the chips a department starts. */
    const under = (name: string) =>
      sheet.getByRole('heading', { name }).getBoundingClientRect().top -
      sheet.getByRole('navigation').getBoundingClientRect().bottom
    await marked('Direção')
    await play.userEvent.click(chip('Efeitos visuais'))
    await marked('Efeitos visuais')
    // The people over it take their own height as they are drawn.
    await waitFor(() =>
      expect(Math.abs(under('Efeitos visuais') - 20)).toBeLessThan(20),
    )
    // Too short to reach the top.
    await play.userEvent.click(chip('Outras funções'))
    await expect(sheet.getByText('Zuleica Maia')).toBeVisible()
    await marked('Outras funções')
    // Nobody there has a photo: only the compact list.
    await expect(
      sheet
        .getByRole('region', { name: 'Outras funções' })
        .querySelector('img'),
    ).toBeNull()
    body.scrollTop = 0
    await marked('Direção')
  },
}

/** A job with no word in Portuguese is read as English, alone. */
export const FuncaoEmIngles: Story = {
  decorators: [
    withCrew([
      {
        title: 'Outras funções',
        people: [
          {
            key: 1,
            name: 'Zuleica Maia',
            jobs: 'Pigeon Wrangler, Dublê',
            jobParts: [
              { text: 'Pigeon Wrangler', language: 'en' },
              { text: 'Dublê' },
            ],
          },
        ],
      },
    ]),
  ],
  play: async (play) => {
    const { sheet } = await opened(play)
    const job = sheet.getByText('Pigeon Wrangler')
    await expect(job).toHaveAttribute('lang', 'en')
    const line = job.parentElement!
    await expect(line).toHaveTextContent(/^Pigeon Wrangler, Dublê$/)
    await expect(line).not.toHaveAttribute('lang')
  },
}

/** TMDB has nobody. */
export const SemEquipe: Story = {
  decorators: [withCrew([])],
  play: async (play) => {
    const { sheet } = await opened(play)
    await expect(
      sheet.getByText('O TMDB não tem a equipe deste título.'),
    ).toBeVisible()
  },
}

/** Nothing to open where the Ficha names nobody. */
export const FichaSemEquipe: Story = {
  args: {
    page: {
      ...FILM_PAGE,
      details: {
        ...FILM_PAGE.details,
        crew: { ...FILM_PAGE.details.crew, director: [], writer: [] },
      },
    },
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.queryByRole('button', { name: 'Ver toda a equipe' }),
    ).toBeNull()
  },
}
