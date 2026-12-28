import { COUNTRY_SEARCH } from '@filmes/finder/country-search'
import { PREVIEW } from '@filmes/finder/preview-words'
import { type FilmRelease, RELEASES } from '@filmes/finder/release-dates'
import { FELLOWSHIP_RELEASES } from '../../../packages/finder/story-releases'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { expect, screen, waitFor, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FilmReleases } from './film-releases'
import { releasesQuery } from './film-releases-query'

// The timeline of a film's releases (#4522): dozens of countries, twenty of them on one day, from 2001 to 2026. A date
// opens its countries under it, and "Ver tudo" is a grid of the countries with a search.

const FILM = 'tt0120737'

/** A decorator: the releases are read already. */
const withReleases = (releases: readonly FilmRelease[]) =>
  function Releases(Story: () => ReactNode) {
    const [client] = useState(() => {
      const next = new QueryClient()
      next.setQueryData(releasesQuery(FILM).queryKey, [...releases])
      return next
    })
    return (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    )
  }

export default {
  title: 'Title page/FilmReleases',
  component: FilmReleases,
  args: { film: FILM },
  decorators: [withReleases(FELLOWSHIP_RELEASES), dark],
  parameters: { axe: true, tapTargets: true },
} satisfies Meta<typeof FilmReleases>

type Story = StoryObj<typeof FilmReleases>

export const Timeline: Story = {
  play: async ({ canvas }) => {
    const list = await canvas.findByRole('list', { name: RELEASES.title })
    const dates = within(list).getAllByRole('button')
    await expect(dates[0]).toHaveAccessibleName(
      '10 dez 2001. Pré-estreia: Reino Unido.',
    )
    const { left, right } = dates[0]!.getBoundingClientRect()
    await expect(left >= 0 && right <= window.innerWidth).toBe(true)
    // Brazil's dates say so in words, and only them.
    const marked = dates.filter((date) => within(date).queryByText('Brasil'))
    await expect(
      marked.map((date) => date.getAttribute('aria-label')!.slice(0, 11)),
    ).toEqual(['1 jan 2002.', '14 ago 2002', '16 jan 2026'])
    // Nothing in a card is cut, however many countries it has.
    for (const date of dates)
      await expect(date.scrollHeight).toBeLessThanOrEqual(date.clientHeight)
  },
}

/** One date opens at a time, right under the timeline. */
export const OpenDate: Story = {
  play: async ({ canvas, userEvent }) => {
    const date = (name: RegExp) => canvas.findByRole('button', { name })
    const many = await date(/^19 dez 2001/)
    await expect(within(many).getByText('+15')).toBeVisible()
    await userEvent.click(many)
    await expect(many).toHaveAttribute('aria-expanded', 'true')
    const day = canvas.getByRole('region', { name: '19 dez 2001' })
    await expect(within(day).getAllByRole('listitem')).toHaveLength(19)
    // Two types on one day, each country with its own.
    await expect(
      within(day).getByText('Hungria').parentElement,
    ).toHaveTextContent('Pré-estreia · 12')
    await expect(
      within(day).getByText('França').parentElement,
    ).toHaveTextContent('Cinema · TP')
    await userEvent.click(await date(/^10 dez 2001/))
    await expect(canvas.queryByText('Hungria')).toBeNull()
    await expect(canvas.getByText('Reino Unido')).toBeVisible()
    await userEvent.click(await date(/^10 dez 2001/))
    await expect(canvas.queryByText('Reino Unido')).toBeNull()
    await userEvent.click(many)
  },
}

/** "Ver tudo": a country found without its accent, and all its dates. */
export const Countries: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', {
        name: PREVIEW.allOf(RELEASES.title),
      }),
    )
    const sheet = within(
      await screen.findByRole('dialog', { name: RELEASES.title }),
    )
    const field = await sheet.findByRole('searchbox', {
      name: COUNTRY_SEARCH.label,
    })
    const tiles = () => sheet.queryAllByRole('button', { expanded: false })
    await userEvent.type(field, 'JAPAO')
    await waitFor(() => expect(tiles()).toHaveLength(1))
    await userEvent.type(field, 'x')
    await expect(sheet.getByRole('status')).toHaveTextContent(
      'Nenhum país com “JAPAOx”.',
    )
    await userEvent.clear(field)
    await userEvent.click(sheet.getByRole('button', { name: /^Brasil/ }))
    await expect(sheet.getByText('14 ago 2002: Física · 12')).toBeVisible()
    await expect(sheet.getByText('16 jan 2026: Cinema · 12')).toBeVisible()
  },
}

/** No date in Brazil: nothing says "Brasil", nor that it is missing. */
export const NoBrazil: Story = {
  decorators: [
    withReleases(FELLOWSHIP_RELEASES.filter(({ code }) => code !== 'BR')),
  ],
  play: async ({ canvas }) => {
    await canvas.findByRole('button', { name: /^10 dez 2001/ })
    await expect(canvas.queryByText(/Brasil/)).toBeNull()
  },
}
