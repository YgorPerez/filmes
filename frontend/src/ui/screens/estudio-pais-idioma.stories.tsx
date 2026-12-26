import type { Meta, StoryObj } from '@storybook/react-vite'
import { type ComponentProps, useState } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import type { FacetPage } from '@filmes/engine'
import type { FacetSearch } from '@filmes/finder/facet-search'
import { FacetScreen, UnknownFacet } from '../facet-screen'
import { PageSkeleton } from '../page-skeleton'
import { onScreen } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// `/estudio/$id`, `/pais/$id` and `/idioma/$id` (#3817): the titles of a studio, a country or an original language, under
// Explorar's own filters.

const option = (id: string, label: string, films: number) => ({
  id,
  label,
  films,
})

const BRASIL: FacetPage = {
  kind: 'country',
  id: 'Q155',
  name: 'Brasil',
  total: 126,
  shows: 0,
  seen: 15,
}

/** A studio only TMDB has (#3819). */
const NORTHLIGHT: FacetPage = {
  kind: 'studio',
  id: 'tmdb-company-601',
  name: 'Northlight',
  total: 2,
  shows: 0,
  seen: 0,
}

/** The screen with the address' search kept here. */
function Screen({
  search: first,
  ...props
}: ComponentProps<typeof FacetScreen>) {
  const [search, setSearch] = useState<FacetSearch>(first)
  return (
    <FacetScreen
      {...props}
      search={search}
      onSearch={(next) => {
        props.onSearch?.(next)
        setSearch(next)
      }}
    />
  )
}

export default {
  title: 'Screens/Página de estúdio, país ou idioma',
  component: FacetScreen,
  render: (args) => <Screen {...args} />,
  ...onScreen('/pais/Q155'),
  args: {
    page: BRASIL,
    gallery: {
      films: SAMPLE_CARDS,
      total: 126,
      more: false,
      options: {
        genres: [
          option('Drama', 'Drama', 640),
          option('Comedy', 'Comédia', 410),
        ],
        countries: [
          option('Q155', 'Brasil', 126),
          option('Q45', 'Portugal', 40),
        ],
        languages: [option('Q5146', 'português', 330)],
        moods: ['leve', 'tenso'],
        services: [{ id: 8, name: 'Netflix' }],
        curatedLists: [],
        awards: [],
        topRated: { size: 250, minVotes: 25000 },
        tags: [],
        serviceRow: [{ id: 8, name: 'Netflix', logo: null }],
      },
    },
    search: {},
    onSearch: fn(),
    origin: 'https://finder.example',
  },
} satisfies Meta<typeof FacetScreen>

type Story = StoryObj<typeof FacetScreen>

/** A country's page as a Dono sees it: how much of it she has seen, and the
 * way to Explorar with the country on. */
export const Web: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: 'Brasil' }),
    ).toBeVisible()
    await expect(canvas.getByText('126 filmes, 12% vistos')).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Ver no Explorar' }),
    ).toHaveAttribute('href', '/explorar?pais=Q155')
    await expect(
      canvas.getByRole('button', { name: 'Compartilhar' }),
    ).toBeVisible()
    await expect(canvas.queryByRole('button', { name: /^Tirar/ })).toBeNull()
  },
}

/** A filter narrows the grid and never says another total; its chip takes
 * it out, and the order is a person's page's. */
export const Filtered: Story = {
  args: { search: { genero: 'Drama', ordem: 'votos' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('126 filmes, 12% vistos')).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Tirar Drama' }))
    await expect(args.onSearch).toHaveBeenLastCalledWith({ ordem: 'votos' })

    await userEvent.click(
      canvas.getByRole('button', { name: 'Ordenar e exibir: Mais votados' }),
    )
    const body = within(canvasElement.ownerDocument.body)
    const newest = await body.findByRole('link', { name: 'Mais novos' })
    await expect(newest).toHaveAttribute('href', '/pais/Q155')
    await userEvent.click(newest)
    await expect(args.onSearch).toHaveBeenLastCalledWith({})
  },
}

/** Filters that leave nothing: the way back keeps the order. */
export const NothingLeft: Story = {
  args: {
    search: { genero: 'Drama', ordem: 'votos' },
    gallery: {
      films: [],
      total: 0,
      more: false,
      options: {
        genres: [option('Drama', 'Drama', 640)],
        countries: [],
        languages: [],
        moods: [],
        services: [],
        curatedLists: [],
        awards: [],
        topRated: { size: 250, minVotes: 25000 },
        tags: [],
        serviceRow: [],
      },
    },
  },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole('link', { name: /filtros/i }),
    )
    await expect(args.onSearch).toHaveBeenLastCalledWith({ ordem: 'votos' })
  },
}

/** A visitor reads how many titles there are, and nothing of anyone. */
export const Visitor: Story = {
  ...onScreen('/pais/Q155', 'visitor'),
  args: { page: { ...BRASIL, seen: null }, visitor: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('126 filmes')).toBeVisible()
    await expect(canvas.queryByText(/visto/)).toBeNull()
  },
}

/** A studio only TMDB has goes to Explorar as any other (#3820). */
export const OnlyOnTmdb: Story = {
  ...onScreen('/estudio/tmdb-company-601'),
  args: { page: NORTHLIGHT },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: 'Northlight' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Ver no Explorar' }),
    ).toHaveAttribute('href', '/explorar?estudio=tmdb-company-601')
  },
}

/** A country that is no title's main one. */
export const Empty: Story = {
  args: { page: { ...BRASIL, total: 0, seen: 0 } },
}

/** The filters changed, and their list is on its way. */
export const Pending: Story = {
  args: { search: { genero: 'Drama' }, pending: true },
}

/** While the page comes. */
export const Loading: Story = { render: () => <PageSkeleton shape="grid" /> }

export const Unavailable: Story = { args: { page: null } }

export const Unknown: Story = { render: () => <UnknownFacet kind="studio" /> }
