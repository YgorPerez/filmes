import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within, waitFor, userEvent } from 'storybook/test'
import {
  Poster,
  PosterCard,
  PosterCardSkeleton,
  ShelfRowSkeleton,
} from './poster'
import { dark, light, SAMPLE_FILMS } from './theme-decorators'
import { PosterCover, TapeCase } from './film-cover'
import { TmdbImage } from './tmdb-image'
import { ShelfItem, ShelfRow } from './shelf-row'
import { ExplorePreview } from './explore-preview'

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

const posterCardMeta = {
  title: 'Design system/Poster card',
  parameters: { axe: true, tapTargets: true },
  component: PosterCard,
  args: { film: SAMPLE_FILMS[2]!, href: '#filme', className: 'w-[120px]' },
  decorators: [light],
} satisfies Meta<typeof PosterCard>

type PosterCardStory = StoryObj<typeof posterCardMeta>

export const PosterCardCard: PosterCardStory = {
  render: (args) => <posterCardMeta.component {...args} />,
  parameters: posterCardMeta.parameters,
  decorators: posterCardMeta.decorators,
  args: posterCardMeta.args,
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('link')
    await expect(card).toHaveTextContent('Ainda Estou Aqui')
    await expect(card).toHaveTextContent('previsto 8,9 para você')
  },
}

/** With how sure the Nota prevista is (#1702): "previsto 8,9 · 80%". */
export const PosterCardWithConfidence: PosterCardStory = {
  render: (args) => <posterCardMeta.component {...args} />,
  parameters: posterCardMeta.parameters,
  decorators: posterCardMeta.decorators,
  args: {
    ...posterCardMeta.args,
    film: { ...SAMPLE_FILMS[2]!, confidence: 0.8 },
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('link')
    await expect(card).toHaveTextContent('previsto 8,9 · 80%')
    await expect(card).toHaveTextContent(
      'previsto 8,9 para você, 80% de confiança',
    )
  },
}

export const PosterCardWithSeal: PosterCardStory = {
  render: (args) => <posterCardMeta.component {...args} />,
  parameters: posterCardMeta.parameters,
  decorators: posterCardMeta.decorators,
  args: { ...posterCardMeta.args, seal: 'Escolha do app' },
}

/** A watched mark's Curtidas and comments on the poster's corner (#1681). */
export const PosterCardWithBadge: PosterCardStory = {
  render: (args) => <posterCardMeta.component {...args} />,
  parameters: posterCardMeta.parameters,
  decorators: posterCardMeta.decorators,
  args: { ...posterCardMeta.args, badge: '♥ 3', facts: '9 de 10' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link')).toHaveTextContent(
      '♥ 3',
    )
  },
}

export const PosterCardLongTitle: PosterCardStory = {
  render: (args) => <posterCardMeta.component {...args} />,
  parameters: posterCardMeta.parameters,
  decorators: posterCardMeta.decorators,
  args: { ...posterCardMeta.args, film: SAMPLE_FILMS[12]! },
}

/** Three across, as the grid at 390px, and their skeletons. */
export const PosterCardGridDark: PosterCardStory = {
  parameters: posterCardMeta.parameters,
  args: posterCardMeta.args,
  decorators: [dark],
  render: () => (
    <div className="grid grid-cols-3 gap-x-3 gap-y-5">
      {SAMPLE_FILMS.slice(0, 3).map((film, i) => (
        <PosterCard
          key={film.id}
          film={film}
          href="#"
          seal={i === 0 ? 'Novo' : undefined}
        />
      ))}
      <PosterCardSkeleton />
      <PosterCardSkeleton />
      <PosterCardSkeleton />
    </div>
  ),
}

/** A Lançamento whose original title differs: it sits under the title (#1971). */
export const PosterCardOriginalTitle: PosterCardStory = {
  render: (args) => <posterCardMeta.component {...args} />,
  parameters: posterCardMeta.parameters,
  decorators: posterCardMeta.decorators,
  args: {
    ...posterCardMeta.args,
    film: {
      ...SAMPLE_FILMS[2]!,
      title: 'Guardiões: Hora Final',
      originalTitle: 'Guardians: Final Hour',
    },
    facts: '20 de nov.',
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link')).toHaveTextContent(
      'Guardians: Final Hour',
    )
  },
}

/** A release out of the Catálogo: its date in place of the year, no link. */
export const PosterCardNoLink: PosterCardStory = {
  render: (args) => <posterCardMeta.component {...args} />,
  parameters: posterCardMeta.parameters,
  decorators: posterCardMeta.decorators,
  args: { ...posterCardMeta.args, href: undefined, facts: '12 de dez.' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('link')).toBeNull()
    await expect(page.getByText('12 de dez.')).toBeVisible()
  },
}

// The tape's case: a cover without a poster.

const tapeCaseMeta = {
  component: TapeCase,
  args: { cover: 'Um Sonho de Liberdade', className: 'w-[120px]' },
} satisfies Meta<typeof TapeCase>

type TapeCaseStory = StoryObj<typeof tapeCaseMeta>

export const TapeCaseWithTitle: TapeCaseStory = {
  render: (args) => <tapeCaseMeta.component {...args} />,
  args: tapeCaseMeta.args,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Um Sonho de Liberdade'),
    ).toBeVisible()
  },
}

export const TapeCaseEmpty: TapeCaseStory = {
  render: (args) => <tapeCaseMeta.component {...args} />,
  args: tapeCaseMeta.args,
}

/** A poster that does not load: the title on the cover, never the
 * broken-image glyph (#274), and never a blank while it tries (#968). */
export const TapeCaseBrokenPoster: TapeCaseStory = {
  render: (args) => <tapeCaseMeta.component {...args} />,
  args: {
    ...tapeCaseMeta.args,
    cover: (
      <PosterCover
        src="/nao-existe.jpg"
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

/** The queue's narrow tape: the title still on the cover, in label size
 * (#274). */
export const TapeCaseSmall: TapeCaseStory = {
  render: (args) => <tapeCaseMeta.component {...args} />,
  args: {
    ...tapeCaseMeta.args,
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
    className: 'w-[120px] bg-surface-2',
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
          <PosterCard film={film} href={`#${film.id}`} />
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

// The design system at work on a sketch of Explorar, for the owner's approval (#986). Open on the phone viewport, in
// both themes.

const explorePreviewMeta = {
  title: 'Design system/Preview: Explorar',
  component: ExplorePreview,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
} satisfies Meta<typeof ExplorePreview>

type ExplorePreviewStory = StoryObj<typeof explorePreviewMeta>

/** Filter, see the count move, apply, take one out and undo. */
export const ExplorePreviewLight: ExplorePreviewStory = {
  render: (args) => <explorePreviewMeta.component {...args} />,
  parameters: explorePreviewMeta.parameters,
  decorators: [
    (ExplorePreviewStory) => (
      <div data-theme="light">
        <ExplorePreviewStory />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getAllByRole('button', { name: /^Filtros/ })[0]!)
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await userEvent.click(sheet.getByRole('button', { name: /^Brasil/ }))
    await userEvent.click(sheet.getByRole('button', { name: 'Ver 4 filmes' }))
    await expect(page.getByText('4 filmes')).toBeVisible()
    await expect(page.getByText('Escolha do app')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Tirar Brasil' }))
    await expect(page.getByText('15 filmes')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Desfazer' }))
    await expect(page.getByText('4 filmes')).toBeVisible()
    // The notice closed by hand takes the undo with it.
    await userEvent.click(page.getByRole('button', { name: 'Tirar Brasil' }))
    await userEvent.click(page.getByRole('button', { name: 'Fechar aviso' }))
    await expect(page.queryByRole('button', { name: 'Desfazer' })).toBeNull()
  },
}

/** Films or shows: the switch keeps the pick. */
export const ExplorePreviewDark: ExplorePreviewStory = {
  render: (args) => <explorePreviewMeta.component {...args} />,
  parameters: explorePreviewMeta.parameters,
  decorators: [
    (ExplorePreviewStory) => (
      <div data-theme="dark">
        <ExplorePreviewStory />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('15 filmes')).toBeVisible()
    await userEvent.click(page.getByRole('radio', { name: 'Séries' }))
    await expect(page.getByRole('radio', { name: 'Séries' })).toBeChecked()
  },
}

/** The sheet closed without "Ver": the draft goes, the band stays. */
export const ExplorePreviewClosedWithoutVer: ExplorePreviewStory = {
  render: (args) => <explorePreviewMeta.component {...args} />,
  parameters: explorePreviewMeta.parameters,
  args: { initialFilters: { genre: { Drama: 'include' } } },
  decorators: [
    (ExplorePreviewStory) => (
      <div data-theme="light">
        <ExplorePreviewStory />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('button', { name: /^Filtros · 1/ }))
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await userEvent.click(sheet.getByRole('button', { name: /^Brasil/ }))
    await userEvent.click(sheet.getByRole('button', { name: 'Fechar' }))
    await expect(page.getByText('10 filmes')).toBeVisible()
  },
}

export const ExplorePreviewLoading: ExplorePreviewStory = {
  render: (args) => <explorePreviewMeta.component {...args} />,
  parameters: explorePreviewMeta.parameters,
  args: { loading: true },
  decorators: [
    (ExplorePreviewStory) => (
      <div data-theme="dark">
        <ExplorePreviewStory />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Carregando filmes'),
    ).toBeInTheDocument()
    await expect(
      canvasElement.querySelector('[aria-busy="true"]'),
    ).not.toBeNull()
  },
}

export const ExplorePreviewSheetOpen: ExplorePreviewStory = {
  render: (args) => <explorePreviewMeta.component {...args} />,
  parameters: explorePreviewMeta.parameters,
  args: {
    initialSheet: true,
    initialFilters: { genre: { Drama: 'include', Terror: 'exclude' } },
  },
  decorators: [
    (ExplorePreviewStory) => (
      <div data-theme="dark">
        <ExplorePreviewStory />
      </div>
    ),
  ],
}

export const ExplorePreviewEmpty: ExplorePreviewStory = {
  render: (args) => <explorePreviewMeta.component {...args} />,
  parameters: explorePreviewMeta.parameters,
  args: {
    initialFilters: {
      genre: { Terror: 'include', Animação: 'include' },
      country: { Brasil: 'include' },
    },
  },
  decorators: [
    (ExplorePreviewStory) => (
      <div data-theme="light">
        <ExplorePreviewStory />
      </div>
    ),
  ],
  // The empty state clears the filters.
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Nenhum filme com esses filtros' }),
    ).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Limpar filtros' }))
    await expect(page.getByText('15 filmes')).toBeVisible()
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
      <Poster {...args} fraction={1} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('assistido 49%')).toBeInTheDocument()
    await expect(canvas.getAllByText(/assistido/)).toHaveLength(1)
  },
}
