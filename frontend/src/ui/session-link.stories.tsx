// The Presente's side of the Link da Sessão: the names, the night's list,
// the header once she chose, and the link that no longer opens.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmCover } from './kit/film-cover'
import { APP_PICK } from './kit/sticker'
import {
  LinkFilms,
  LinkHeader,
  LinkPicker,
  LinkUnavailable,
} from './session-link'
import { PEOPLE, VIEW, VOTED } from './session-link.fixture'
import { PARTICIPATION } from './session-link.copy'

const VOTE = {
  deck: '/participar/votar?sessao=s&chave=k&presente=iara',
  revote: '/participar/votar?sessao=s&chave=k&presente=iara&mudar=true',
}
const QUESTIONS = '/participar/perguntas?sessao=s&chave=k&presente=iara'

const meta = {
  component: LinkFilms,
  args: { view: VIEW, vote: VOTE, questions: QUESTIONS },
  // The link's page column, as `routes/participar.tsx` lays it out.
  decorators: [
    (Story) => (
      <div className="min-h-dvh bg-ground">
        <main className="mx-auto flex w-full max-w-[640px] flex-col gap-xl px-2xl py-3xl max-[480px]:px-lg">
          <Story />
        </main>
      </div>
    ),
  ],
} satisfies Meta<typeof LinkFilms>

export default meta

type Story = StoryObj<typeof meta>

export const Films: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('list', { name: PARTICIPATION.films }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: PARTICIPATION.vote }),
    ).toBeVisible()
  },
}

/** After her Votos: she is done; the film that came in later is an
 * optional extra, not the orange button (#939). */
export const AfterVoting: Story = {
  args: { view: VOTED },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(PARTICIPATION.voted)).toBeVisible()
    await expect(canvas.getByText(PARTICIPATION.arrivedLead(1))).toBeVisible()
  },
}

/** An Indicação added a film to the ones the filmes picked (#939). */
export const NominatedLead: Story = {
  args: { view: { ...VIEW, nominated: 1 } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(PARTICIPATION.lead(VIEW.films.length, 1)),
    ).toBeVisible()
  },
}

/** Her own Indicação came in after her Votos (#935): the row says who
 * nominated it, not that it is waiting for her, and nothing came in to
 * vote on: it counts as her sim (#967). */
export const Nominated: Story = {
  args: {
    view: {
      ...VOTED,
      films: VOTED.films.map((f) =>
        f.mine === null
          ? { ...f, nomination: { by: ['você'], yours: true } }
          : f,
      ),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('indicado por você')).toBeVisible()
    await expect(canvas.queryByText(PARTICIPATION.arrived)).toBeNull()
    await expect(canvas.queryByText(PARTICIPATION.arrivedLead(1))).toBeNull()
  },
}

/** After her Votos, the group's Ordem put another film first: the film
 * the app would have put first carries the seal (#1001). */
export const AppPick: Story = {
  args: {
    view: {
      ...VOTED,
      films: VOTED.films.map((f, i) => (i === 1 ? { ...f, appPick: true } : f)),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(APP_PICK.seal)).toBeInTheDocument()
    await expect(canvas.getByText(APP_PICK.hint)).toBeVisible()
  },
}

/** Quem já viu?, folded above the films (#967). */
export const WithSeenCheck: Story = {
  args: {
    seenCheck: (
      <details className="border-t border-rule">
        <summary className="flex min-h-touch items-center font-display font-bold">
          Mostrar os 30 filmes
        </summary>
      </details>
    ),
  },
}

export const AllVoted: Story = {
  args: {
    view: {
      ...VOTED,
      films: VOTED.films.map((f) => ({ ...f, mine: 'yes' as const })),
      questions: 0,
    },
  },
}

export const Picker: Story = {
  render: () => (
    <LinkPicker
      view={{ ...VIEW, selected: null, films: [] }}
      hrefFor={(person) => `/participar?presente=${person}`}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: PARTICIPATION.pick }),
    ).toBeVisible()
    // The Dono who opened the Session votes on her Cartaz, not here.
    await expect(canvas.queryByRole('link', { name: /Bruno/u })).toBeNull()
    await expect(canvas.getByRole('link', { name: 'Iara' })).toBeVisible()
  },
}

export const UnknownName: Story = {
  render: () => (
    <LinkPicker
      view={{ ...VIEW, selected: null, films: [] }}
      hrefFor={(person) => `/participar?presente=${person}`}
      unknown
    />
  ),
}

export const Header: Story = {
  render: () => (
    <LinkHeader
      person={PEOPLE[1]!}
      notYou="/participar?sessao=s&chave=k"
      cartaz="/sessoes/s"
    />
  ),
}

export const Broken: Story = {
  render: () => <LinkUnavailable closed={null} />,
}

export const Closed: Story = {
  render: () => <LinkUnavailable closed={{ chosen: 'Dia de Feira' }} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/Vocês viram Dia de Feira/u),
    ).toBeVisible()
  },
}

export const ClosedWithoutFilm: Story = {
  render: () => <LinkUnavailable closed={{ chosen: null }} />,
}

export const Deleted: Story = {
  render: () => <LinkUnavailable closed="deleted" />,
}

/** A poster that does not load: the tape falls back to the title, and the
 * small one to its initial. */
export const PosterFails: Story = {
  render: () => (
    <div className="flex items-start gap-lg">
      <FilmCover
        poster="/nao-existe.jpg"
        title="As Horas Lentas"
        sizes="160px"
        className="w-[160px]"
      />
      <FilmCover
        poster="/nao-existe.jpg"
        title="As Horas Lentas"
        sizes="64px"
        small
        className="w-[64px]"
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByText('As Horas Lentas')).toBeVisible()
    await expect(await canvas.findByText('A')).toBeVisible()
  },
}
