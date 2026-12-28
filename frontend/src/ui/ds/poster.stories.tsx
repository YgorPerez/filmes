import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within, waitFor } from 'storybook/test'
import { Poster } from './poster'
import { CARD_LINK, FinderCard } from './finder-card'
import { CardMenu } from './card-menu'
import { ShelfRowSkeleton } from './finder-card-skeleton'
import { dark, light, SAMPLE_FILMS } from './theme-decorators'
import { PosterCover, BlankCover } from './film-cover'
import { TmdbImage } from './tmdb-image'
import { ShelfItem, ShelfRow } from './shelf-row'

export default { title: 'Design system/Poster' } satisfies Meta

const posterMeta = {
  title: 'Design system/Poster',
  parameters: { axe: true, tapTargets: true },
  component: Poster,
  args: {
    title: 'O Fabuloso Destino de Amélie Poulain',
    className: 'w-[120px]',
  },
  decorators: [light],
} satisfies Meta<typeof Poster>

type PosterStory = StoryObj<typeof posterMeta>

/** No poster: the title, set on the sunken tone. */
export const PosterMissing: PosterStory = {
  render: (args) => <posterMeta.component {...args} />,
  parameters: posterMeta.parameters,
  decorators: posterMeta.decorators,
  args: posterMeta.args,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Amélie/)).toBeVisible()
  },
}

/** An address that is not TMDB's, so the story never reaches the network. */
export const PosterWithImage: PosterStory = {
  render: (args) => <posterMeta.component {...args} />,
  parameters: posterMeta.parameters,
  decorators: posterMeta.decorators,
  args: { ...posterMeta.args, src: '/nao-existe.jpg', priority: true },
  play: async ({ canvasElement }) => {
    const img = canvasElement.querySelector('img')
    await expect(img?.getAttribute('fetchpriority')).toBe('high')
    await expect(img).not.toHaveAttribute('srcset')
  },
}

export const PosterMissingDark: PosterStory = {
  render: (args) => <posterMeta.component {...args} />,
  parameters: posterMeta.parameters,
  args: posterMeta.args,
  decorators: [dark],
}

/** At the Feed's 64px, a long title wraps at word breaks from the top,
 * smaller with the box, never cut inside a word (#1105). */
export const PosterMissingNarrow: PosterStory = {
  render: (args) => <posterMeta.component {...args} />,
  parameters: posterMeta.parameters,
  decorators: posterMeta.decorators,
  args: {
    ...posterMeta.args,
    title: 'O Agente da U.N.C.L.E.: Noir essencial',
    className: 'w-16',
  },
  play: async ({ canvasElement }) => {
    const title = within(canvasElement).getByText(/U\.N\.C\.L\.E\./)
    await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth)
    const box = canvasElement
      .querySelector('.aspect-\\[2\\/3\\]')
      ?.getBoundingClientRect()
    await expect(
      title.getBoundingClientRect().top - (box?.top ?? 0),
    ).toBeLessThanOrEqual(10)
  },
}

// A cover without a poster.

const blankCoverMeta = {
  component: BlankCover,
  args: { cover: 'Um Sonho de Liberdade', className: 'w-[120px]' },
} satisfies Meta<typeof BlankCover>

type BlankCoverStory = StoryObj<typeof blankCoverMeta>

export const BlankCoverWithTitle: BlankCoverStory = {
  render: (args) => <blankCoverMeta.component {...args} />,
  args: blankCoverMeta.args,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Um Sonho de Liberdade'),
    ).toBeVisible()
  },
}

export const BlankCoverEmpty: BlankCoverStory = {
  render: (args) => <blankCoverMeta.component {...args} />,
  args: blankCoverMeta.args,
}

/** A poster that does not load: the title on the cover, never the
 * broken-image glyph (#274), and never a blank while it tries (#968). The
 * empty image fails without a request, however slow the server is (#3101). */
export const BlankCoverBrokenPoster: BlankCoverStory = {
  render: (args) => <blankCoverMeta.component {...args} />,
  args: {
    ...blankCoverMeta.args,
    cover: (
      <PosterCover
        src="data:,"
        title="Vento Norte"
        alt="Cartaz de Vento Norte"
        sizes="120px"
      />
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Vento Norte')).toBeVisible()
    await waitFor(() => expect(canvasElement.querySelector('img')).toBeNull())
    await expect(within(canvasElement).getByText('Vento Norte')).toBeVisible()
  },
}

/** The queue's narrow cover: the title still on the cover, in label size
 * (#274). */
export const BlankCoverSmall: BlankCoverStory = {
  render: (args) => <blankCoverMeta.component {...args} />,
  args: {
    ...blankCoverMeta.args,
    cover: 'Vento Norte (2020)',
    small: true,
    className: 'w-20',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Vento Norte (2020)'),
    ).toBeVisible()
  },
}

// A TMDB poster sized for its slot (#897). The story uses an address that is not TMDB's, so it never reaches the
// network: the image fails and the attributes are what is checked.

const tmdbImageMeta = {
  component: TmdbImage,
  args: {
    src: '/nao-existe.jpg',
    kind: 'poster',
    sizes: '120px',
    alt: '',
    className: 'w-[120px] bg-sunken',
  },
} satisfies Meta<typeof TmdbImage>

type TmdbImageStory = StoryObj<typeof tmdbImageMeta>

/** The poster's box is reserved before it loads (2:3), and it decodes off
 * the main thread. */
export const TmdbImagePoster: TmdbImageStory = {
  render: (args) => <tmdbImageMeta.component {...args} />,
  args: tmdbImageMeta.args,
  play: async ({ canvasElement }) => {
    const img = canvasElement.querySelector('img')
    await expect(img?.getAttribute('width')).toBe('342')
    await expect(img?.getAttribute('height')).toBe('513')
    await expect(img?.getAttribute('decoding')).toBe('async')
  },
}

/** The first poster on the screen: eager, and fetched first. */
export const TmdbImageFirstPoster: TmdbImageStory = {
  render: (args) => <tmdbImageMeta.component {...args} />,
  args: { ...tmdbImageMeta.args, load: 'priority' },
  play: async ({ canvasElement }) => {
    const img = canvasElement.querySelector('img')
    await expect(img?.getAttribute('fetchpriority')).toBe('high')
    await expect(img?.getAttribute('loading')).toBe('eager')
  },
}

function Shelf() {
  return (
    <ShelfRow title="Para você">
      {SAMPLE_FILMS.slice(0, 6).map((film) => (
        <ShelfItem key={film.id}>
          <a href={`#${film.id}`} aria-label={film.title} className={CARD_LINK}>
            <FinderCard
              film={{ id: film.id, title: film.title, year: film.year }}
            />
          </a>
        </ShelfItem>
      ))}
    </ShelfRow>
  )
}

const shelfRowMeta = {
  title: 'Design system/Shelf row',
  component: Shelf,
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof Shelf>

type ShelfRowStory = StoryObj<typeof shelfRowMeta>

/** The shelf is a titled list of links, one card each. */
export const ShelfRowRow: ShelfRowStory = {
  render: (args) => <shelfRowMeta.component {...args} />,
  parameters: shelfRowMeta.parameters,
  decorators: shelfRowMeta.decorators,
  play: async ({ canvasElement }) => {
    const shelf = within(canvasElement).getByRole('region', {
      name: 'Para você',
    })
    await expect(within(shelf).getAllByRole('link')).toHaveLength(6)
  },
}

export const ShelfRowDark: ShelfRowStory = {
  render: (args) => <shelfRowMeta.component {...args} />,
  parameters: shelfRowMeta.parameters,
  decorators: [dark],
}

export const ShelfRowLoading: ShelfRowStory = {
  parameters: shelfRowMeta.parameters,
  decorators: shelfRowMeta.decorators,
  render: () => <ShelfRowSkeleton />,
}

/** A card that takes the focus shows whole in the row, not cut at its
 * edge (#1290); under the carousel too (#1337). */
export const ShelfRowFocusShowsTheCard: ShelfRowStory = {
  render: (args) => <shelfRowMeta.component {...args} />,
  parameters: shelfRowMeta.parameters,
  decorators: shelfRowMeta.decorators,
  play: async ({ canvasElement }) => {
    const links = within(canvasElement).getAllByRole('link')
    const last = links.at(-1)
    last?.focus()
    const row = canvasElement.querySelector('[data-slot="carousel-content"]')
    const slot = last?.closest('li')
    if (!row || !slot) throw new Error('the shelf has no row')
    await waitFor(async () => {
      const inRow = row.getBoundingClientRect()
      const card = slot.getBoundingClientRect()
      await expect(card.left).toBeGreaterThanOrEqual(Math.floor(inRow.left))
      await expect(card.right).toBeLessThanOrEqual(Math.ceil(inRow.right))
    })
  },
}

const MANY = Array.from({ length: 32 }, (_, i) => ({
  id: `tt${i}`,
  title: `Maré ${i + 1}`,
  // The tallest card is off screen.
  secondTitle: i === 31 ? 'Tide 32' : undefined,
  airing:
    i === 31
      ? {
          date: '2026-11-22',
          season: 2,
          number: 3,
          airsAt: '2026-11-22T12:00:00Z',
        }
      : undefined,
  year: 2024,
}))

/** The cards past the edge are not drawn, and nothing shows it (#4986): the
 * row is as tall as with all of them, the target of a ⋯ still reaches past its
 * slot, and a card far along the row takes the focus. */
export const ShelfRowSkipsWhatIsOffScreen: ShelfRowStory = {
  parameters: shelfRowMeta.parameters,
  decorators: shelfRowMeta.decorators,
  render: () => (
    // A name of its own: a row opens where the last one of its name stood.
    <ShelfRow title="Marés">
      {MANY.map((film) => (
        <ShelfItem key={film.id} film={film}>
          <CardMenu film={film} row="shelf" href={`#${film.id}`}>
            <a
              href={`#${film.id}`}
              aria-label={film.title}
              className={CARD_LINK}
            >
              <FinderCard menu film={film} />
            </a>
          </CardMenu>
        </ShelfItem>
      ))}
    </ShelfRow>
  ),
  play: async ({ canvasElement }) => {
    const slots = [...canvasElement.querySelectorAll('li')]
    const drawn = (slot: Element) =>
      slot.querySelector('a')!.checkVisibility({ contentVisibilityAuto: true })
    await waitFor(() => expect(drawn(slots.at(-1)!)).toBe(false))
    await expect(drawn(slots[0]!)).toBe(true)

    const row = canvasElement.querySelector('ul')!
    const root = canvasElement.ownerDocument.documentElement
    const original = root.style.fontSize
    try {
      for (const size of [original, '20px']) {
        root.style.fontSize = size
        await waitFor(() => expect(drawn(slots[31]!)).toBe(false))
        const before = row.getBoundingClientRect().height
        for (const slot of slots) slot.style.contentVisibility = 'visible'
        await expect(row.getBoundingClientRect().height).toBeCloseTo(before, 0)
        for (const slot of slots) slot.style.contentVisibility = ''
      }
    } finally {
      root.style.fontSize = original
    }
    const { height } = row.getBoundingClientRect()

    const dots = within(slots[0]!).getByRole('button')
    const { right, top } = dots.getBoundingClientRect()
    await expect(right).toBeGreaterThan(slots[0]!.getBoundingClientRect().right)
    // The first card is drawn again a frame after its style is back.
    await waitFor(() =>
      expect(
        dots.contains(document.elementFromPoint(right - 2, top + 20)),
      ).toBe(true),
    )

    within(slots[31]!).getByRole('link').focus()
    await waitFor(() => expect(drawn(slots[31]!)).toBe(true))
    await expect(row.getBoundingClientRect().height).toBeCloseTo(height, 0)
  },
}

export const PlaybackProgress: PosterStory = {
  decorators: posterMeta.decorators,
  parameters: posterMeta.parameters,
  args: posterMeta.args,
  render: (args) => (
    <div className="flex flex-wrap gap-2">
      <Poster {...args} />
      <Poster {...args} fraction={0.49} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('assistido 49%')).toBeInTheDocument()
    await expect(canvas.getAllByText(/assistido/)).toHaveLength(1)
  },
}
