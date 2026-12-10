// The Presente's side of the Link da Sessão: the names, the night's list,
// the header once she chose, and the link that no longer opens.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmCover } from './session-marks'
import { APP_PICK } from './session-marks.copy'
import {
  LinkFilms,
  LinkHeader,
  LinkPicker,
  LinkUnavailable,
} from './session-link'
import { PEOPLE, VIEW, VOTED } from './session-link.fixture'
import { PARTICIPATION } from './session-link.copy'
import { buttonVariants } from './session-actions'
import { VOTES } from './session-votes.copy'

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
      <div className="min-h-dvh bg-canvas">
        <main className="mx-auto flex w-full max-w-[640px] flex-col gap-xl px-2xl py-3xl max-[480px]:px-lg">
          <Story />
        </main>
      </div>
    ),
  ],
} satisfies Meta<typeof LinkFilms>

export default meta

type Story = StoryObj<typeof meta>

const linkOf = (canvasElement: HTMLElement, name: string | RegExp) =>
  within(canvasElement).getByRole('link', { name })

/** Before any Voto: the films, every Voto asked for, the Perguntas, and
 * the veto rule in the buttons' colour but not as a button (pass 4 F2). */
const beforeAnyVoto = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const list = screen.getByRole('list', { name: PARTICIPATION.films })
  await expect(list.querySelectorAll('li')).toHaveLength(3)
  await expect(screen.getByText(PARTICIPATION.lead(3))).toBeTruthy()
  await expect(
    screen.getAllByText(PARTICIPATION.imdb('7,6', '12 mil')),
  ).toHaveLength(3)
  await expect(
    linkOf(canvasElement, PARTICIPATION.vote).getAttribute('href'),
  ).toBe(VOTE.deck)
  await expect(screen.queryByRole('link', { name: VOTES.revote })).toBeNull()
  await expect(
    linkOf(canvasElement, VOTES.questions).getAttribute('href'),
  ).toBe(QUESTIONS)
  await expect(
    screen.getByText(PARTICIPATION.questionsLead('Bruno')),
  ).toBeTruthy()
  await expect(screen.queryByText(/^Saiu da noite/u)).toBeNull()
  await expect(screen.queryByText(PARTICIPATION.arrived)).toBeNull()
  // No legend over the films: the tutorial and the buttons say it (#1413).
  await expect(
    screen.queryByText(VOTES.rule.noDoes, { exact: false }),
  ).toBeNull()
}

/** After her Votos the newcomer is no new to-do: not the orange button,
 * said in words, with the way to change her Votos (#939). */
const afterHerVotos = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const extra = linkOf(canvasElement, PARTICIPATION.voteNew(1))
  await expect(extra.className).not.toBe(buttonVariants())
  await expect(extra.getAttribute('href')).toBe(VOTE.deck)
  await expect(screen.getAllByText(PARTICIPATION.mine('yes'))).toHaveLength(2)
  await expect(screen.queryByText('Novo')).toBeNull()
  await expect(screen.getAllByText(PARTICIPATION.arrived)).toHaveLength(1)
  await expect(
    screen.queryByText(/entr(ou|aram) depois do seu voto/u),
  ).toBeNull()
  await expect(
    screen.getByText(PARTICIPATION.leftNo(['Sal e Ferrugem'])),
  ).toBeTruthy()
  await expect(linkOf(canvasElement, VOTES.revote).getAttribute('href')).toBe(
    VOTE.revote,
  )
}

/** Every film voted and no question: the status is text, Mudar votos is
 * the way on, and no invite nor veto rule is left. */
const everyFilmVoted = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.getAllByText(PARTICIPATION.mine('yes'))).toHaveLength(3)
  await expect(
    screen.getByRole('heading', { level: 1, name: VOTES.sent }),
  ).toBeTruthy()
  await expect(linkOf(canvasElement, VOTES.revote).getAttribute('href')).toBe(
    VOTE.revote,
  )
  await expect(screen.queryByText(PARTICIPATION.questionsTitle)).toBeNull()
  await expect(
    screen.queryByText(VOTES.rule.noDoes, { exact: false }),
  ).toBeNull()
}

/** Quem já viu? comes above the films (#967). */
const seenCheckAbove = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const seen = screen.getByText('Mostrar os 30 filmes')
  const list = screen.getByRole('list', { name: PARTICIPATION.films })
  await expect(
    seen.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
}

/** A name not in the Session: the warning, and who called her. */
const unknownName = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.getByRole('status').textContent).toBe(
    PARTICIPATION.unknownPerson,
  )
  await expect(screen.queryByRole('link', { name: /Bruno/u })).toBeNull()
  await expect(linkOf(canvasElement, 'Iara').getAttribute('href')).toBe(
    '/participar?presente=iara',
  )
  await expect(screen.getByText(/Bruno chamou você/u)).toBeTruthy()
}

/** Her pages are headed with her name and the way back to the names. */
const herHeader = async (canvasElement: HTMLElement) => {
  await expect(within(canvasElement).getByText('Iara')).toBeTruthy()
  await expect(
    linkOf(canvasElement, PARTICIPATION.notYou).getAttribute('href'),
  ).toBe('/participar?sessao=s&chave=k')
}

const brokenLink = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(
    screen.getByRole('heading', { name: PARTICIPATION.unavailable.broken }),
  ).toBeTruthy()
  await expect(
    screen.getByText(PARTICIPATION.unavailable.brokenLead),
  ).toBeTruthy()
}

const closedSession = async (canvasElement: HTMLElement) => {
  await expect(
    within(canvasElement).getByRole('heading', {
      name: PARTICIPATION.unavailable.closed,
    }),
  ).toBeTruthy()
}

const closedWithoutFilm = async (canvasElement: HTMLElement) => {
  await expect(
    within(canvasElement).getByText(PARTICIPATION.unavailable.closedLead(null)),
  ).toBeTruthy()
}

export const Films: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('list', { name: PARTICIPATION.films }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: PARTICIPATION.vote }),
    ).toBeVisible()
    await beforeAnyVoto(canvasElement)
  },
}

/** After her Votos: she is done; the film that came in later is an
 * optional extra, not the orange button (#939). */
export const AfterVoting: Story = {
  args: {
    view: VOTED,
    invites: {
      nominate: { href: '/participar/indicar?sessao=s&chave=k&presente=iara' },
      taste: '/participar/importar?sessao=s&chave=k&presente=iara',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // One status, as on the deck's page after sending (#1355).
    await expect(
      canvas.getByRole('heading', { level: 1, name: VOTES.sent }),
    ).toBeVisible()
    await expect(canvas.getByText(VOTES.after)).toBeVisible()
    await expect(canvas.getByText(PARTICIPATION.optional)).toBeVisible()
    await afterHerVotos(canvasElement)
  },
}

/** After her Votos, Quem já viu? is a row of "Se quiser", after the
 * films that came in later, not a card over the list (#1413). */
export const SeenRowAfterVoting: Story = {
  args: {
    view: VOTED,
    seenRow: (
      <details>
        <summary className="flex min-h-14 items-center px-4">
          Marcar o que já vi (29 filmes)
        </summary>
      </details>
    ),
  },
  play: async ({ canvasElement }) => {
    const section = within(canvasElement)
      .getByText(PARTICIPATION.optional)
      .closest('section')
    if (!section) throw new Error('no "Se quiser"')
    const rows = within(section)
      .getAllByRole('listitem')
      .map((li) => li.textContent ?? '')
    await expect(rows[0]).toContain(PARTICIPATION.voteNew(1))
    await expect(rows[1]).toContain('Marcar o que já vi (29 filmes)')
  },
}

/** A child looks (#1222): the lead says what to do in her words, and each
 * row has the ClassInd badge for the parent beside her. The label leaves
 * her own age off (the platform takes it out). */
export const ChildLooks: Story = {
  args: {
    view: {
      ...VIEW,
      selected: { ...PEOPLE[1]!, child: true },
      shelf: ['leve'],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(PARTICIPATION.childLead(VIEW.films.length)),
    ).toBeVisible()
    await expect(
      canvas.getByRole('img', { name: 'Classificação indicativa: 14 anos' }),
    ).toBeVisible()
    await expect(canvas.getByRole('img', { name: 'Livre' })).toBeVisible()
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
    await expect(
      canvas.queryByRole('link', { name: PARTICIPATION.voteNew(1) }),
    ).toBeNull()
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
      <details className="border-t border-line">
        <summary className="flex min-h-touch items-center font-bold">
          Mostrar os 30 filmes
        </summary>
      </details>
    ),
  },
  play: async ({ canvasElement }) => {
    await seenCheckAbove(canvasElement)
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
  play: async ({ canvasElement }) => {
    await everyFilmVoted(canvasElement)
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
  play: async ({ canvasElement }) => {
    await unknownName(canvasElement)
  },
}

export const Header: Story = {
  render: () => (
    <LinkHeader
      person={PEOPLE[1]!}
      notYou="/participar?sessao=s&chave=k"
      cartaz="/sessoes/s"
    />
  ),
  play: async ({ canvasElement }) => {
    await herHeader(canvasElement)
  },
}

export const Broken: Story = {
  render: () => <LinkUnavailable closed={null} />,
  play: async ({ canvasElement }) => {
    await brokenLink(canvasElement)
  },
}

export const Closed: Story = {
  render: () => <LinkUnavailable closed={{ chosen: 'Dia de Feira' }} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/Vocês viram Dia de Feira/u),
    ).toBeVisible()
    await closedSession(canvasElement)
  },
}

export const ClosedWithoutFilm: Story = {
  render: () => <LinkUnavailable closed={{ chosen: null }} />,
  play: async ({ canvasElement }) => {
    await closedWithoutFilm(canvasElement)
  },
}

export const Deleted: Story = {
  render: () => <LinkUnavailable closed="deleted" />,
}

/** A poster that does not load: the tape falls back to the title, the
 * small one too, set smaller, never a lone letter that reads as a number
 * beside the rank (#1225). */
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
        className="w-[64px]"
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const titles = await canvas.findAllByText('As Horas Lentas')
    await expect(titles).toHaveLength(2)
    for (const title of titles) await expect(title).toBeVisible()
    await expect(canvas.queryByText('A')).toBeNull()
  },
}
