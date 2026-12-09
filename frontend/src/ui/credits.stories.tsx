// `/creditos`: every source, with the notice its terms ask for and TMDB's
// logo. The list is the engine's `CREDITS`, copied here as props.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Credits } from './credits'
import { CREDIT_USES, CREDITS_PAGE } from './credits.copy'

const meta = {
  component: Credits,
  // Each link and button a finger can hit (#922).
  parameters: { layout: 'fullscreen', tapTargets: true },
  args: {
    credits: [
      {
        source: 'IMDb',
        url: 'https://www.imdb.com',
        notice:
          'Information courtesy of IMDb (https://www.imdb.com). Used with permission.',
      },
      {
        source: 'TMDB',
        url: 'https://www.themoviedb.org',
        notice:
          'This product uses the TMDB API but is not endorsed or certified by TMDB.',
      },
      {
        source: 'Tag Genome',
        url: 'https://grouplens.org/datasets/movielens/tag-genome-2021/',
        notice:
          'Tag Genome 2021, de Kotkov, Maslov e Neovius (https://grouplens.org/datasets/movielens/tag-genome-2021/), sob licença CC BY-NC 3.0 (https://creativecommons.org/licenses/by-nc/3.0/)',
      },
      {
        source: 'Does the Dog Die',
        url: 'https://www.doesthedogdie.com',
        notice: 'Powered by DoesTheDogDie.com',
      },
      {
        source: 'Letterboxd',
        url: 'https://letterboxd.com',
        notice: null,
      },
    ],
  },
} satisfies Meta<typeof Credits>

export default meta

type Story = StoryObj<typeof meta>

export const Sources: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: CREDITS_PAGE.title }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'TMDB' })).toHaveAttribute(
      'href',
      'https://www.themoviedb.org',
    )
    const items = page.getAllByRole('listitem')
    await expect(items).toHaveLength(5)
    // TMDB: named once, by the logo its terms require, with what filmes
    // takes from it and its notice.
    const tmdb = within(items[1]!)
    await expect(items[1]!.querySelector('img[data-logo="tmdb"]')).toBeTruthy()
    await expect(
      tmdb.getByRole('heading', { level: 2, name: 'TMDB' }).textContent,
    ).toBe('')
    await expect(tmdb.getByText(CREDIT_USES.TMDB)).toBeVisible()
    await expect(
      tmdb.getByText(
        'This product uses the TMDB API but is not endorsed or certified by TMDB.',
      ),
    ).toBeVisible()
    // A source with no notice and no logo.
    const letterboxd = within(items[4]!)
    await expect(
      letterboxd.getByRole('link', { name: 'Letterboxd' }),
    ).toBeVisible()
    await expect(items[4]!.querySelector('img')).toBeNull()
    await expect(letterboxd.getByText(CREDIT_USES.Letterboxd)).toBeVisible()
    // Each address in a notice is a link, the words kept.
    const notice = page.getByText(/Information courtesy/u)
    await expect(notice.textContent).toBe(
      'Information courtesy of IMDb (https://www.imdb.com). Used with permission.',
    )
    await expect(
      within(notice)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href')),
    ).toEqual(['https://www.imdb.com'])
  },
}
