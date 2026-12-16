import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within, userEvent } from 'storybook/test'
import backdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import poster from '../fixture-posters/tt9000101.svg?url'
import { Button } from './button'
import {
  FilmHeader,
  FilmHeaderSkeleton,
  FilmRow,
  FilmRowSkeleton,
  EvidenceKey,
  EvidenceLine,
  StrengthMark,
} from './film-header'
import { dark, light } from './theme-decorators'
import { FilmCover, FilmTitle } from './film-cover'
import { Avatar } from './avatar'

export default { title: 'Design system/FilmHeader' } satisfies Meta

const filmHeaderMeta = {
  title: 'Design system/Film header',
  parameters: { axe: true, tapTargets: true },
  component: FilmHeader,
  args: {
    film: {
      title: 'Ainda Estou Aqui',
      facts: '2024 · 2h 17 · Drama',
      imdb: 8.2,
      imdbVotes: '120 mil votos',
      predicted: 8.9,
      synopsis:
        'Rio de Janeiro, 1971. Eunice Paiva vê a vida da família virar quando o marido, o ex-deputado Rubens Paiva, é levado pelos militares e não volta.',
    },
    actions: (
      <>
        <Button icon="bookmark">Quero ver</Button>
        <Button variant="secondary" icon="eye">
          Já vi
        </Button>
      </>
    ),
  },
  decorators: [light],
} satisfies Meta<typeof FilmHeader>

type FilmHeaderStory = StoryObj<typeof filmHeaderMeta>

export const FilmHeaderHeader: FilmHeaderStory = {
  render: (args) => <filmHeaderMeta.component {...args} />,
  parameters: filmHeaderMeta.parameters,
  decorators: filmHeaderMeta.decorators,
  args: filmHeaderMeta.args,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Ainda Estou Aqui',
    )
    await expect(page.getByText('previsto')).toBeVisible()
  },
}

export const FilmHeaderOriginalTitle: FilmHeaderStory = {
  render: (args) => <filmHeaderMeta.component {...args} />,
  parameters: filmHeaderMeta.parameters,
  decorators: filmHeaderMeta.decorators,
  args: {
    ...filmHeaderMeta.args,
    film: {
      title: 'O Fabuloso Destino de Amélie Poulain',
      originalTitle: 'Le Fabuleux Destin d’Amélie Poulain',
      facts: '2001 · 2h 02 · Comédia, Romance',
      imdb: 8.3,
      predicted: null,
    },
  },
}

export const FilmHeaderHeaderDark: FilmHeaderStory = {
  render: (args) => <filmHeaderMeta.component {...args} />,
  parameters: filmHeaderMeta.parameters,
  args: filmHeaderMeta.args,
  decorators: [dark],
}

export const FilmHeaderLoading: FilmHeaderStory = {
  parameters: filmHeaderMeta.parameters,
  args: filmHeaderMeta.args,
  decorators: [dark],
  render: () => <FilmHeaderSkeleton />,
}

/** With the still behind the head (#990), fading into the room; the
 * title on the room's own tone. */
const WITH_BACKDROP = {
  title: 'O Farol de Areia',
  originalTitle: 'The Sand Lighthouse',
  facts: '2012 · 1h 52 · Drama',
  posterUrl: poster,
  backdropUrl: backdrop,
  imdb: 7.9,
  imdbVotes: '45 mil votos',
  imdbHref: 'https://www.imdb.com/title/tt9000101/',
  predicted: 8.4,
}

export const FilmHeaderBackdrop: FilmHeaderStory = {
  render: (args) => <filmHeaderMeta.component {...args} />,
  parameters: filmHeaderMeta.parameters,
  decorators: filmHeaderMeta.decorators,
  args: { ...filmHeaderMeta.args, film: WITH_BACKDROP },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByTestId('film-backdrop')).toBeInTheDocument()
    await expect(page.getByRole('link', { name: /IMDb/ })).toHaveAttribute(
      'href',
      'https://www.imdb.com/title/tt9000101/',
    )
  },
}

export const FilmHeaderBackdropDark: FilmHeaderStory = {
  render: (args) => <filmHeaderMeta.component {...args} />,
  parameters: filmHeaderMeta.parameters,
  args: { ...filmHeaderMeta.args, film: WITH_BACKDROP },
  decorators: [dark],
}

const filmRowMeta = {
  title: 'Design system/Film row',
  parameters: { axe: true, tapTargets: true },
  component: FilmRow,
  args: {
    title: 'Central do Brasil',
    facts: '1998 · Walter Salles · 1h 53',
    reason: 'Deu 10 de 10 a Ainda Estou Aqui (2024), também de Walter Salles.',
    predicted: 8.4,
    href: '#filme',
  },
  decorators: [light],
} satisfies Meta<typeof FilmRow>

type FilmRowStory = StoryObj<typeof filmRowMeta>

/** The whole row opens the film. */
export const FilmRowLink: FilmRowStory = {
  render: (args) => <filmRowMeta.component {...args} />,
  parameters: filmRowMeta.parameters,
  decorators: filmRowMeta.decorators,
  args: filmRowMeta.args,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link')).toHaveTextContent(
      'Central do Brasil',
    )
  },
}

/** An action at the end, in place of the chevron. */
export const FilmRowWithAction: FilmRowStory = {
  render: (args) => <filmRowMeta.component {...args} />,
  parameters: filmRowMeta.parameters,
  decorators: filmRowMeta.decorators,
  args: {
    ...filmRowMeta.args,
    end: <Button variant="secondary">Já vi</Button>,
    predicted: null,
  },
}

export const FilmRowNoLink: FilmRowStory = {
  render: (args) => <filmRowMeta.component {...args} />,
  parameters: filmRowMeta.parameters,
  decorators: filmRowMeta.decorators,
  args: { ...filmRowMeta.args, href: undefined, reason: undefined },
}

export const FilmRowListDark: FilmRowStory = {
  parameters: filmRowMeta.parameters,
  args: filmRowMeta.args,
  decorators: [dark],
  render: (args) => (
    <div className="divide-y divide-line">
      <FilmRow {...args} />
      <FilmRowSkeleton reason />
      <FilmRowSkeleton />
    </div>
  ),
}

// A film's tape on the Link da Sessão: the poster, or the title without one.

const filmCoverMeta = {
  component: FilmCover,
  args: {
    poster: null,
    title: 'Um Sonho de Liberdade',
    sizes: '120px',
    className: 'w-[120px]',
  },
} satisfies Meta<typeof FilmCover>

type FilmCoverStory = StoryObj<typeof filmCoverMeta>

export const FilmCoverWithTitle: FilmCoverStory = {
  render: (args) => <filmCoverMeta.component {...args} />,
  args: filmCoverMeta.args,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Um Sonho de Liberdade'),
    ).toBeVisible()
  },
}

/** A narrow tape writes the title too, set smaller: never a lone initial,
 * which beside a rank reads as a number ("O" as 0, #1225). */
export const FilmCoverSmall: FilmCoverStory = {
  render: (args) => <filmCoverMeta.component {...args} />,
  args: { ...filmCoverMeta.args, small: true, className: 'w-[48px]' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Um Sonho de Liberdade')).toBeVisible()
    await expect(canvas.queryByText('U')).toBeNull()
  },
}

/** A poster that does not load: the title on the cover. */
export const FilmCoverBrokenPoster: FilmCoverStory = {
  render: (args) => <filmCoverMeta.component {...args} />,
  args: {
    ...filmCoverMeta.args,
    poster: '/nao-existe.jpg',
    title: 'Vento Norte',
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Vento Norte'),
    ).toBeVisible()
  },
}

/** A narrow tape, the Feed's 64px: a long title wraps at word breaks and
 * shrinks with the tape, from its top, never cut inside a word ("Noir
 * essenci", #1105). */
export const FilmCoverNarrowLongTitle: FilmCoverStory = {
  render: (args) => <filmCoverMeta.component {...args} />,
  args: {
    ...filmCoverMeta.args,
    title: 'O Agente da U.N.C.L.E.: Noir essencial',
    sizes: '64px',
    className: 'w-16',
  },
  play: async ({ canvasElement }) => {
    const title = within(canvasElement).getByText(/U\.N\.C\.L\.E\./)
    await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth)
    await expect(title.scrollHeight).toBeLessThanOrEqual(title.clientHeight)
    const box = title.parentElement?.getBoundingClientRect()
    await expect(title.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      box?.bottom ?? 0,
    )
    await expect(
      title.getBoundingClientRect().top - (box?.top ?? 0),
    ).toBeLessThanOrEqual(10)
  },
}

/** Small tapes with no width of their own, side by side: each one the
 * same 40px, whatever its title (the group stats' "P", "I", "R", #1105). */
export const FilmCoverSmallSameHeight: FilmCoverStory = {
  render: (args) => (
    <div className="flex items-start gap-2">
      {['Pacto de Sangue', 'Ida', 'Wolf'].map((title) => (
        <FilmCover key={title} {...args} title={title} className={undefined} />
      ))}
    </div>
  ),
  args: { ...filmCoverMeta.args, small: true },
  play: async ({ canvasElement }) => {
    const heights = [
      ...canvasElement.querySelectorAll('.aspect-\\[2\\/3\\]'),
    ].map((box) => box.getBoundingClientRect().height)
    await expect(heights).toHaveLength(3)
    await expect(new Set(heights).size).toBe(1)
    await expect(heights[0]).toBeCloseTo(60, 0)
  },
}

// A film's name on every screen (#471): the Brazilian title, the original under it, a long pair that wraps on the
// phone, and a title alone.

const filmTitleMeta = {
  component: FilmTitle,
  args: {
    as: 'h2',
    title: 'Um Sonho de Liberdade',
    original: 'The Shawshank Redemption',
    titleClassName: 'font-display text-title text-balance',
  },
} satisfies Meta<typeof FilmTitle>

type FilmTitleStory = StoryObj<typeof filmTitleMeta>

export const FilmTitleWithOriginal: FilmTitleStory = {
  render: (args) => <filmTitleMeta.component {...args} />,
  args: filmTitleMeta.args,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Um Sonho de Liberdade' }),
    ).toBeVisible()
    const original = canvas.getByText('The Shawshank Redemption')
    await expect(original).toBeVisible()
    // The original is under the heading, not in it, and says no language
    // the engine did not give.
    await expect(original.closest('h2')).toBeNull()
    await expect(original).not.toHaveAttribute('lang')
  },
}

/** The engine gives no original when it is the title itself. */
export const FilmTitleNoOriginal: FilmTitleStory = {
  render: (args) => <filmTitleMeta.component {...args} />,
  args: { ...filmTitleMeta.args, title: 'Cidade de Deus', original: null },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('Cidade de Deus')
  },
}

/** Long titles wrap inside a phone's column, never past it. */
export const FilmTitleLongTitles: FilmTitleStory = {
  render: (args) => <filmTitleMeta.component {...args} />,
  args: {
    ...filmTitleMeta.args,
    title:
      'O Senhor dos Anéis: A Sociedade do Anel, Versão Estendida do Diretor',
    original:
      'The Lord of the Rings: The Fellowship of the Ring (Extended Edition)',
  },
  decorators: [
    (FilmTitleStory) => (
      <div style={{ maxWidth: 320 }}>
        <FilmTitleStory />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(
      canvasElement.clientWidth + 1,
    )
  },
}

/** A row of a list: the year after the title, a link to its page. */
export const FilmTitleInAList: FilmTitleStory = {
  render: (args) => <filmTitleMeta.component {...args} />,
  args: {
    ...filmTitleMeta.args,
    as: 'span',
    title: 'Solaris',
    original: 'Солярис',
    originalLanguage: 'ru',
    year: 1972,
    href: '/filme/tt0069293',
    titleClassName: 'font-semibold',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link')).toHaveAttribute(
      'href',
      '/filme/tt0069293',
    )
    await expect(canvas.getByRole('link')).toHaveTextContent('Solaris (1972)')
    await expect(canvas.getByText('Солярис')).toHaveAttribute('lang', 'ru')
  },
}

/** A Portuguese original is the page's language: no `lang`. */
export const FilmTitlePortugueseOriginal: FilmTitleStory = {
  render: (args) => <filmTitleMeta.component {...args} />,
  args: {
    ...filmTitleMeta.args,
    title: 'Tropa de Elite',
    original: 'Tropa de Elite 1',
    originalLanguage: 'pt',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Tropa de Elite 1'),
    ).not.toHaveAttribute('lang')
  },
}

// The lines of "Por que" (#990): the Força in amber dots and in words.

function Lines() {
  return (
    <div className="flex flex-col gap-3">
      <EvidenceKey />
      <ul
        aria-label="Por que pode ser para você"
        className="flex flex-col gap-3"
      >
        <EvidenceLine strength="strong" source="Letterboxd do Bruno">
          deu 10 de 10 a Cais (2010), da mesma série
        </EvidenceLine>
        <EvidenceLine strength="moderate">
          3 pessoas de gosto parecido deram 9,6 de 10 em média a este filme
        </EvidenceLine>
        <EvidenceLine strength="weak" against>
          deu 4 de 10 a O Farol de Areia (2012), também de Helena Prado
        </EvidenceLine>
      </ul>
    </div>
  )
}

const evidenceLineMeta = {
  title: 'Design system/Evidence line',
  parameters: { axe: true },
  component: Lines,
  decorators: [light],
} satisfies Meta<typeof Lines>

type EvidenceLineStory = StoryObj<typeof evidenceLineMeta>

export const EvidenceLineStrengths: EvidenceLineStory = {
  render: (args) => <evidenceLineMeta.component {...args} />,
  parameters: evidenceLineMeta.parameters,
  decorators: evidenceLineMeta.decorators,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('img', { name: 'Força forte' })).toBeVisible()
    await expect(page.getByText('pesa contra')).toBeVisible()
    // The key says the dots in words, once (#1034).
    await expect(page.getByText('moderada')).toBeVisible()
    await expect(page.getByText('Fonte: Letterboxd do Bruno')).toBeVisible()
  },
}

export const EvidenceLineStrengthsDark: EvidenceLineStory = {
  render: (args) => <evidenceLineMeta.component {...args} />,
  parameters: evidenceLineMeta.parameters,
  decorators: [dark],
}

/** The mark alone, as the Cartaz and a Pessoa's Declarados draw it
 * (#1216): every level, a guess with no dot, and one against the film. */
export const EvidenceLineMarks: EvidenceLineStory = {
  parameters: evidenceLineMeta.parameters,
  decorators: evidenceLineMeta.decorators,
  render: () => (
    <p className="flex items-center gap-4">
      <StrengthMark strength="strong" />
      <StrengthMark strength="moderate" />
      <StrengthMark strength="weak" />
      <StrengthMark strength="guess" />
      <StrengthMark strength="strong" against />
    </p>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('img', { name: 'Força palpite' }),
    ).toHaveAttribute('data-level', '0')
    await expect(
      page.getAllByRole('img', { name: 'Força forte' }),
    ).toHaveLength(2)
  },
}

/** One line per elo (#1535): the Evidências through Maria Bello read as
 * one reason, each of them under "ver de onde vem". */
export const EvidenceLineGroupedElo: EvidenceLineStory = {
  parameters: evidenceLineMeta.parameters,
  decorators: evidenceLineMeta.decorators,
  render: () => (
    <ul className="flex flex-col gap-3">
      <EvidenceLine
        strength="strong"
        details={[
          {
            text: 'disse que ama Os Suspeitos (2013), também com Maria Bello',
            source: 'Letterboxd do Bruno',
            strength: 'strong',
          },
          {
            text: 'com Maria Bello no elenco, como 2 filmes a que deu nota alta: Gente Grande (2010) e Os Suspeitos (2013)',
            source: 'Wikidata',
            strength: 'moderate',
          },
        ]}
      >
        com Maria Bello, de Os Suspeitos e Gente Grande
      </EvidenceLine>
    </ul>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText('com Maria Bello, de Os Suspeitos e Gente Grande'),
    ).toBeVisible()
    await userEvent.click(page.getByText('ver de onde vem'))
    await expect(page.getByText('Fonte: Wikidata')).toBeVisible()
  },
}

// Each Presente's colour, as an avatar, filled and hollow (without a Fato).

const PEOPLE = ['Bruno', 'Vera', 'Iara', 'Quim', 'Lia', 'Teo'].map(
  (name, index) => ({
    color: index + 1,
    initial: name[0] ?? '',
    name,
  }),
)

const avatarMeta = {
  component: Avatar,
  args: { person: PEOPLE[0]! },
} satisfies Meta<typeof Avatar>

type AvatarStory = StoryObj<typeof avatarMeta>

export const AvatarOne: AvatarStory = {
  render: (args) => <avatarMeta.component {...args} />,
  args: avatarMeta.args,
}

/** The 80px face of "Quem está assistindo?" (#1950). */
export const AvatarLarge: AvatarStory = {
  args: { ...avatarMeta.args, large: true },
  render: (args) => <avatarMeta.component {...args} />,
}

export const AvatarColors: AvatarStory = {
  args: avatarMeta.args,
  render: () => (
    <div className="flex flex-col gap-md">
      {[false, true].map((hollow) => (
        <div key={String(hollow)} className="flex items-center gap-sm">
          {PEOPLE.map((person) => (
            <Avatar key={person.name} person={person} hollow={hollow} />
          ))}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    // Filled and hollow, each shows the initial.
    await expect(within(canvasElement).getAllByText('B')).toHaveLength(2)
  },
}
