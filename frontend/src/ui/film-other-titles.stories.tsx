import { COUNTRY_SEARCH } from '@filmes/finder/country-search'
import { OTHER_TITLES, type OtherTitle } from '@filmes/finder/other-titles'
import { PREVIEW } from '@filmes/finder/preview-words'
import { MANY_TITLES } from '../../../packages/finder/story-other-titles'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { expect, screen, waitFor, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { FilmOtherTitles } from './film-other-titles'
import { otherTitlesQuery } from './other-titles-query'

// The names of a title in other countries (#4523): long ones, Arabic, Hindi and Chinese ones, over a flag that is white
// and one that is black under the words. "Ver tudo" is a grid of the countries with a search.

const FILM = 'tt0120737'

/** A decorator: the titles are read already. */
const withTitles = (titles: readonly OtherTitle[]) =>
  function Titles(Story: () => ReactNode) {
    const [client] = useState(() => {
      const next = new QueryClient()
      next.setQueryData(otherTitlesQuery(FILM).queryKey, [...titles])
      return next
    })
    return (
      <QueryClientProvider client={client}>
        <Story />
      </QueryClientProvider>
    )
  }

export default {
  title: 'Title page/FilmOtherTitles',
  component: FilmOtherTitles,
  args: { film: FILM },
  decorators: [withTitles(MANY_TITLES), dark],
  parameters: { axe: true, tapTargets: true },
} satisfies Meta<typeof FilmOtherTitles>

type Story = StoryObj<typeof FilmOtherTitles>
type Canvas = Parameters<NonNullable<Story['play']>>[0]['canvas']

/** A CSS color's red, green, blue and opacity, as Chrome paints it. */
function painted(color: string) {
  const brush = new OffscreenCanvas(1, 1).getContext('2d')!
  brush.fillStyle = color
  brush.fillRect(0, 0, 1, 1)
  return [...brush.getImageData(0, 0, 1, 1).data]
}

const luminance = (rgb: readonly number[]) => {
  const [r, g, b] = rgb.map((channel) => {
    const part = channel / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** WCAG's contrast of the words on their plate, over a ground of one gray. */
function contrastOver(ground: number, words: Element) {
  const [r, g, b, alpha] = painted(
    getComputedStyle(words.parentElement!).backgroundColor,
  )
  const plate = [r!, g!, b!].map(
    (channel) => (channel * alpha! + ground * (255 - alpha!)) / 255,
  )
  const text = painted(getComputedStyle(words).color).slice(0, 3)
  const [low, high] = [luminance(plate), luminance(text)].toSorted(
    (one, other) => one - other,
  )
  return (high! + 0.05) / (low! + 0.05)
}

/** Every title is whole and reads over any flag. */
const readable = async ({ canvas }: { canvas: Canvas }) => {
  const list = await canvas.findByRole('list', { name: OTHER_TITLES.title })
  const cards = within(list).getAllByRole('listitem')
  await expect(cards).toHaveLength(12)
  for (const card of cards) {
    const title = card.querySelector('bdi')!
    await expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight)
    for (const words of [title, title.nextElementSibling!])
      for (const ground of [0, 255])
        await expect(contrastOver(ground, words)).toBeGreaterThanOrEqual(4.5)
    const plate = title.parentElement!
    await expect(plate.offsetHeight).toBeLessThan(card.offsetHeight)
    // In its own direction, from where the others start.
    await expect(
      title.getBoundingClientRect().left - card.getBoundingClientRect().left,
    ).toBe(13)
  }
  const card = (title: string) => within(list).getByText(title)
  await expect(card('منارة الرمال (الجزء 1)')).toHaveAttribute('lang', 'ar')
  await expect(getComputedStyle(card('منارة الرمال (الجزء 1)')).direction).toBe(
    'rtl',
  )
  await expect(card('沙之灯塔')).toHaveAttribute('lang', 'cmn')
  await expect(card('The Sand Lighthouse')).not.toHaveAttribute('lang')
  // Used in several countries: one card, with the first flag.
  const several = card('Der Sandleuchtturm').closest('li, [role=listitem]')!
  await expect(several).toHaveTextContent('Alemanha +2')
  await expect(several).toHaveTextContent('Alemanha, Áustria, Suíça')
  await expect(several.querySelector('img')).toHaveAttribute(
    'src',
    '/flags/DE.svg',
  )
}

export const Cards: Story = { play: readable }
export const CardsLight: Story = {
  decorators: [withTitles(MANY_TITLES), light],
  play: readable,
}

/** No country has a flag: the code stands in it, away from the words. */
export const NoFlag: Story = {
  decorators: [
    withTitles([
      {
        title: 'The Sand Lighthouse',
        countries: ['Mundial'],
        codes: ['XWW'],
        language: 'en',
      },
      { title: 'Zandvuurtoren', countries: [], codes: [], language: null },
    ]),
  ],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('XWW')).toBeVisible()
    await expect(canvas.getByText('?')).toBeVisible()
    await expect(
      canvas.getByText('País não informado', { selector: '[aria-hidden]' }),
    ).toBeVisible()
  },
}

/** "Ver tudo": a country found without its accent, and all its titles. */
export const Countries: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      await canvas.findByRole('button', {
        name: PREVIEW.allOf(OTHER_TITLES.title),
      }),
    )
    const sheet = within(
      await screen.findByRole('dialog', { name: OTHER_TITLES.title }),
    )
    const field = await sheet.findByRole('searchbox', {
      name: COUNTRY_SEARCH.label,
    })
    const tile = (name: RegExp) => sheet.getByRole('button', { name })
    await expect(
      within(tile(/^Egito/)).getByText('منارة الرمال (الجزء 1)'),
    ).toHaveAttribute('lang', 'ar')
    await userEvent.type(field, 'SUICA')
    await waitFor(() =>
      expect(sheet.getAllByRole('button', { expanded: false })).toHaveLength(1),
    )
    await userEvent.click(tile(/^Suíça.*2 títulos/))
    await expect(sheet.getByText('Der Sandleuchtturm')).toHaveAttribute(
      'lang',
      'de',
    )
    await expect(sheet.getByText('Também: Alemanha, Áustria')).toBeVisible()
    await expect(sheet.getByText('Le Phare de sable')).toBeVisible()
    await userEvent.clear(field)
    // The title that IMDb gives no country is there too.
    await userEvent.click(tile(/^País não informado/))
    await expect(sheet.getAllByText('Zandvuurtoren')).toHaveLength(2)
  },
}
