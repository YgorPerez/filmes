import type { Meta, StoryObj } from '@storybook/react-vite'
import { HERO_SHADE } from '@filmes/finder/hero-shade'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import farolBackdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import black from '../fixture-posters/black.svg?url'
import white from '../fixture-posters/white.svg?url'
import farolPoster from '../fixture-posters/tt9000101.svg?url'
import { FinderHero, FinderHeroSkeleton } from './finder-hero'
import { dark, light } from './theme-decorators'

// The hero of Início (#2830, #2943), its words on the page's column. The Casa's, from edge to edge, is in
// `finder-home.stories.tsx`.

const meta = {
  title: 'Design system/Finder hero',
  component: FinderHero,
  parameters: { axe: true, tapTargets: true, layout: 'fullscreen' },
  decorators: [dark],
  args: {
    frame: 'column',
    title: 'Para você',
    film: {
      id: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      runtimeMinutes: 104,
      imdbRating: 7.6,
      poster: farolPoster,
      backdrop: farolBackdrop,
      synopsis:
        'Numa praia do litoral cearense, a faroleira Ilda percebe que a luz do farol apaga sempre na mesma hora, e só ela parece notar.',
    },
    href: '/filme/tt9000101#continuar',
  },
} satisfies Meta<typeof FinderHero>

export default meta
type Story = StoryObj<typeof meta>

const film = meta.args.film
const LONG_TITLE =
  'Aquele Querido Mês de Agosto em que Ninguém Voltou para a Casa do Farol'

const luminance = (rgb: readonly number[]) =>
  rgb
    .map((v) =>
      v / 255 <= 0.04045 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    )
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0)

/** The colour of `css`, laid over `under`. */
function over(css: string, under: readonly number[]) {
  const context = document.createElement('canvas').getContext('2d')!
  context.putImageData(
    new ImageData(new Uint8ClampedArray([...under, 255]), 1, 1),
    0,
    0,
  )
  context.fillStyle = css
  context.fillRect(0, 0, 1, 1)
  return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
}

/** Every line of words reads at 4.5:1 with the picture's `canvas` under the
 * dark it stands on, and stands on that dark from end to end. */
async function reads(canvas: HTMLElement, ground: readonly number[]) {
  const hero = within(canvas).getByRole('region')
  const phone = innerWidth < 600
  const words = hero.querySelector('h2')!.parentElement!
  const room = words.parentElement!
  // On a phone the words' own room is the dark; on a wide screen, the shade,
  // at its thinnest under them: the half of its width, where they end.
  const layer = hero.querySelector<HTMLElement>('.hero-shade')!
  const shades = getComputedStyle(layer).backgroundImage.match(
    /(?:oklab|oklch|rgba?|color)\([^()]*\)/g,
  )!
  // The site's stylesheet and the TV's gradient are the same shade.
  await expect(
    shades.map((color) => Number(/[/,] *([\d.]+)\)$/.exec(color)?.[1])),
  ).toEqual(HERO_SHADE.map(([alpha]) => alpha))
  const dark = over(
    phone
      ? getComputedStyle(room).backgroundColor
      : shades[HERO_SHADE.findIndex(([, at]) => at === 50)]!,
    ground,
  )
  const end = phone
    ? room.getBoundingClientRect().right
    : layer.getBoundingClientRect().left +
      layer.getBoundingClientRect().width / 2
  for (const line of words.querySelectorAll(':scope > :is(p, h2)')) {
    if (!line.checkVisibility()) continue
    const [a, b] = [
      luminance(over(getComputedStyle(line).color, dark)),
      luminance(dark),
    ]
    await expect(
      (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
    ).toBeGreaterThanOrEqual(4.5)
    await expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(end)
  }
}

/** The poster, the title and both buttons stand above the tab bar. */
async function fits(canvas: HTMLElement) {
  const hero = within(canvas).getByRole('region')
  const box = hero.getBoundingClientRect()
  await expect(box.bottom).toBeLessThanOrEqual(innerHeight - 57)
  for (const part of hero.querySelectorAll('h2, a, button')) {
    const at = part.getBoundingClientRect()
    await expect(at.top).toBeGreaterThanOrEqual(box.top)
    await expect(at.bottom).toBeLessThanOrEqual(box.bottom)
  }
}

export const Column: Story = {
  args: { list: fn(async () => ({ watchlist: 'filmes' })) },
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('link', { name: 'Assistir' })).toHaveClass(
      'bg-brand',
    )
    await fits(canvasElement)
    const list = page.getByRole('button', { name: 'Minha lista' })
    await expect(list).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(list)
    await waitFor(() => expect(list).toHaveAttribute('aria-pressed', 'true'))
    await expect(args.list).toHaveBeenCalledWith(
      expect.objectContaining({ id: film.id }),
      true,
    )
  },
}

/** On her list already; it does not leave, and the hero says why. */
export const Listed: Story = {
  args: {
    film: { ...film, watchlist: 'filmes' },
    list: async () => ({
      notice: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const list = page.getByRole('button', { name: 'Minha lista' })
    await expect(list).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(list)
    await waitFor(() =>
      expect(page.getByRole('status')).toHaveTextContent(/^Não deu/),
    )
    await expect(list).toHaveAttribute('aria-pressed', 'true')
    await fits(canvasElement)
  },
}

export const ColumnLight: Story = { decorators: [light] }

/** Beside the first visit's guide, which has the velvet (#2731). */
export const Secondary: Story = {
  args: { primary: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Assistir' }),
    ).not.toHaveClass('bg-brand')
  },
}

const list = async () => ({ watchlist: 'filmes' })

export const WhitePicture: Story = {
  args: {
    list,
    film: {
      ...film,
      title: LONG_TITLE,
      poster: white,
      backdrop: white,
    },
  },
  play: async ({ canvasElement }) => {
    await reads(canvasElement, [255, 255, 255])
    await fits(canvasElement)
  },
}

export const BlackPicture: Story = {
  args: {
    list,
    film: { ...film, poster: black, backdrop: black },
  },
  play: async ({ canvasElement }) => {
    await reads(canvasElement, [0, 0, 0])
  },
}

/** The longest label of Assistir, under the longest title. */
export const LongTitle: Story = {
  args: {
    list,
    film: {
      ...film,
      title: LONG_TITLE,
      kind: 'show',
      position: 72 * 60_000 + 34_000,
      lengthMs: 100 * 60_000,
      episode: { code: 'T12E24' },
    },
  },
  play: async ({ canvasElement }) => fits(canvasElement),
}

export const PosterOnly: Story = {
  args: { list, film: { ...film, backdrop: null } },
}

export const BackdropOnly: Story = {
  args: { list, film: { ...film, poster: null } },
}

export const NoPicture: Story = {
  args: { list, film: { ...film, poster: null, backdrop: null } },
  play: async ({ canvasElement }) => fits(canvasElement),
}

/** While the film is chosen: the same box, so what is under it stays. */
export const Loading: Story = {
  render: (args) => (
    <>
      <div>
        <FinderHeroSkeleton />
      </div>
      <div>
        <FinderHero {...args} list={list} />
      </div>
    </>
  ),
  play: async ({ canvasElement }) => {
    const [waiting, hero] = [
      canvasElement.querySelector('[data-hero-skeleton]')!,
      within(canvasElement).getByRole('region'),
    ].map((box) => box.getBoundingClientRect())
    await expect(waiting!.height).toBe(hero!.height)
    await expect(waiting!.width).toBe(hero!.width)
  },
}
