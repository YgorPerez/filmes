// The Sessions list and a Session's page with its Cartaz.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { BILLBOARD } from './billboard.copy'
import { CLOSED as TOLD, MODEL } from './billboard.fixture'
import { SessionList, SessionScreen } from './sessions'
import { SessionAttendees } from './session-attendees'
import { SESSIONS } from './sessions.copy'
import { NOMINATE } from './nominate.copy'

// The screens' own props: the story leaves the server modules alone.
type SessionItem = NonNullable<
  ComponentProps<typeof SessionList>['sessions']
>[number]
type CartazPage = Exclude<
  ComponentProps<typeof SessionScreen>['page'],
  'unknown' | null
>

const OPEN: SessionItem = {
  id: '2026-11-20-iara',
  date: '2026-11-20',
  request: 'eu e a Iara',
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
  ],
  recommendation: [
    { position: 1, id: 'tt9000101', title: 'O Farol de Areia' },
    { position: 2, id: 'tt9000601', title: 'Pequenos Milagres' },
  ],
  open: true,
  chosen: null,
  moods: ['leve'],
  constraints: ['até 2h', 'com criança de 7 anos'],
  version: 1,
  toTell: true,
  additions: [],
}

const CLOSED: SessionItem = {
  ...OPEN,
  id: '2026-11-19-quim',
  date: '2026-11-19',
  request: null,
  attendees: [{ person: 'quim', name: 'Quim', owner: false }],
  open: false,
  toTell: false,
  chosen: { id: 'tt9000601', title: 'Pequenos Milagres' },
  moods: [],
  constraints: [],
}

const PAGE: CartazPage = {
  session: OPEN,
  billboard: MODEL,
  warnings: [],
  addition: null,
}

const meta = {
  component: SessionList,
  args: {
    viewer: 'bruno',
    sessions: [
      CLOSED,
      {
        ...OPEN,
        version: 2,
        additions: ['chegou a Rosa'],
        household: { name: 'Casa do Bruno', deleted: false },
      },
      {
        ...CLOSED,
        id: 'nada',
        chosen: null,
        household: { name: null, deleted: true },
      },
    ],
  },
} satisfies Meta<typeof SessionList>

export default meta

type Story = StoryObj<typeof meta>

/** What a told row and an open one say, and where their links go. */
const rowsOfTheList = async (rows: HTMLElement[]) => {
  const [open, closed, nothing] = rows
  await expect(
    within(closed!).getByRole('link', { name: /Quim/ }),
  ).toHaveAttribute('href', '/sessoes/2026-11-19-quim')
  await expect(closed).toHaveTextContent('Viram Pequenos Milagres')
  await expect(closed).toHaveTextContent('qui, 19 nov')
  await expect(
    within(closed!).queryByRole('link', { name: 'Contar como foi' }),
  ).toBeNull()
  await expect(
    within(open!).getByRole('link', { name: /Você e Iara/ }),
  ).toHaveAttribute('href', '/sessoes/2026-11-20-iara')
  // The words, then what she added; not the Climas again (#272).
  await expect(open).toHaveTextContent('eu e a Iara + chegou a Rosa')
  await expect(open).not.toHaveTextContent('até 2h')
  // The shelf by title, so the night is easy to place (#272).
  await expect(open).toHaveTextContent('O Farol de Areia · Pequenos Milagres')
  await expect(
    within(open!).getByRole('link', { name: 'Contar como foi' }),
  ).toHaveAttribute('href', '/sessoes/2026-11-20-iara/contar')
  await expect(nothing).toHaveTextContent('Não viram nada')
}

export const List: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Nova Sessão' }),
    ).toHaveAttribute('href', '/sessoes/nova')
    // The Estatísticas of the Dono's Sessions (#623).
    await expect(
      canvas.getByRole('link', { name: 'Estatísticas' }),
    ).toHaveAttribute('href', '/estatisticas/grupo?p=bruno')
    const rows = canvas.getAllByRole('listitem')
    await expect(rows).toHaveLength(3)
    await rowsOfTheList(rows)
    // The open Session comes first, with its state and no version (#936).
    await expect(rows[0]).toHaveTextContent('para contar')
    await expect(rows[0]).not.toHaveTextContent('versão')
    // The Casa it started from, or that it is gone (#489).
    await expect(rows[0]).toHaveTextContent('Casa do Bruno')
    await expect(rows[1]).toHaveTextContent('contada')
    await expect(rows[2]).toHaveTextContent('Casa excluída')
  },
}

/** After Excluir (#936): the list says so. */
export const Deleted: Story = {
  args: { deleted: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Sessão excluída.',
    )
  },
}

/** An empty filter says why, and marks itself as the current one. */
export const PendingEmpty: Story = {
  args: { sessions: [], pendingOnly: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Para contar' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(canvas.getByRole('link', { name: 'Todas' })).toHaveAttribute(
      'href',
      '/sessoes',
    )
    await expect(
      canvas.getByRole('heading', { name: SESSIONS.list.pendingEmpty }),
    ).toBeVisible()
    await expect(canvas.getByText(SESSIONS.list.pendingEmptyLead)).toBeVisible()
  },
}

/** The list is named by its filter. */
export const Pending: Story = {
  args: { sessions: [OPEN], pendingOnly: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('list', { name: 'Para contar' }),
    ).toBeVisible()
  },
}

/** One orange button: the empty state's (#272). */
export const Empty: Story = {
  args: { sessions: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('link', { name: 'Nova Sessão' })).toBeNull()
    await expect(
      canvas.getByRole('link', { name: SESSIONS.list.emptyAction }),
    ).toHaveAttribute('href', '/sessoes/nova')
    await expect(canvas.getByRole('link', { name: 'Todas' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    // Empty, the list says what a Session is and opens one (#272).
    await expect(
      canvas.getByRole('heading', { name: SESSIONS.list.empty }),
    ).toBeVisible()
    await expect(canvas.getByText(SESSIONS.list.emptyLead)).toBeVisible()
    await expect(
      canvas.queryByRole('link', { name: 'Estatísticas' }),
    ).toBeNull()
  },
}

export const ListUnavailable: Story = {
  args: { sessions: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      SESSIONS.unavailable,
    )
    await expect(
      canvas.queryByRole('link', { name: 'Estatísticas' }),
    ).toBeNull()
  },
}

/** The head (#1090, #1509): each Presente whole, the Dono who looks as
 * "Você", linked to her page; Editar Presentes and Editar pedido of an
 * open Session in the ⋯ menu, not in the head. */
const headOfTheSession = async (canvasElement: HTMLElement) => {
  const head = within(within(canvasElement).getByRole('banner'))
  const names = head.getByText(SESSIONS.session.attendeesLabel).parentElement!
  await expect(names.textContent).toBe(
    `${SESSIONS.session.attendeesLabel} Você e Iara`,
  )
  // Nothing cuts the names: they wrap.
  await expect(names.className).not.toContain('truncate')
  await expect(head.getByRole('link', { name: 'Você' })).toHaveAttribute(
    'href',
    '/meu-gosto',
  )
  await expect(head.getByRole('link', { name: 'Iara' })).toHaveAttribute(
    'href',
    '/pessoas/iara',
  )
  // The Forças' key is a row of the menu, not a "?" by the date.
  await expect(head.queryByLabelText(BILLBOARD.legend)).toBeNull()
  // The ⋯ opens a sheet with the rest (#1533).
  await userEvent.click(
    head.getByRole('button', { name: SESSIONS.session.menu }),
  )
  const menu = within(
    await within(canvasElement.ownerDocument.body).findByRole('dialog', {
      name: SESSIONS.session.menuTitle,
    }),
  )
  await expect(
    menu.getByRole('link', { name: 'Editar Presentes' }).getAttribute('href'),
  ).toMatch(/\/sessoes\/2026-11-20-iara\?editar=presentes$/)
  await expect(
    menu.getByRole('link', { name: 'Editar pedido' }).getAttribute('href'),
  ).toMatch(/\/sessoes\/2026-11-20-iara\/pedido$/)
  await expect(
    menu.getByRole('link', { name: SESSIONS.list.feedback }),
  ).toHaveAttribute('href', '/sessoes/2026-11-20-iara/contar')
  await userEvent.click(menu.getByRole('button', { name: 'Fechar' }))
}

export const Session: Story = {
  render: () => <SessionScreen page={PAGE} notice="aberta" />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { level: 1 })).toHaveTextContent(
      'sex, 20 nov',
    )
    // A new Session needs no notice: the Cartaz is it (#272).
    await expect(page.queryByRole('status')).toBeNull()
    await expect(page.getAllByRole('article')).toHaveLength(2)
    await expect(page.getByRole('form', { name: 'Cartaz' })).toHaveAttribute(
      'action',
      '/sessoes/2026-11-20-iara/responder',
    )
    // Only in the head's ⋯ until a match or Hoje é este (#1533).
    await expect(
      page.queryByRole('link', { name: SESSIONS.list.feedback }),
    ).toBeNull()
    await headOfTheSession(canvasElement)
  },
}

/** A list filter in the acrescentar (#1221): the bar says it only counts
 * in the request and leads to Editar o pedido filled with it. */
export const SessionListFilterAsked: Story = {
  render: () => (
    <SessionScreen
      page={PAGE}
      refusal="leitura"
      filters={['nada de animação']}
    />
  ),
  play: async ({ canvasElement }) => {
    const alert = within(within(canvasElement).getByRole('alert'))
    await expect(
      alert.getByRole('link', { name: BILLBOARD.reply.editRequest }),
    ).toHaveAttribute(
      'href',
      '/sessoes/2026-11-20-iara/pedido?filtro=nada+de+anima%C3%A7%C3%A3o',
    )
  },
}

export const SessionWithLink: Story = {
  render: () => (
    <SessionScreen
      page={{
        ...PAGE,
        sessionLink: 'https://cinema.example/participar?sessao=x&chave=y',
      }}
    />
  ),
}

export const SessionAfterReply: Story = {
  render: () => (
    <SessionScreen
      page={{
        ...PAGE,
        warnings: ['só 2 passaram nas Restrições'],
        addition: 'chegou a Iara e o Zeca, parecido com Reprise e Amélie',
        reading: {
          understood: ['Presente: Iara', 'até 1h50'],
          notUnderstood: ['Zeca'],
          ambiguities: [
            {
              field: 'similar',
              words: 'Reprise',
              candidates: [
                { id: 'tt9012601', label: 'Reprise (2011)' },
                { id: 'tt9012602', label: 'Reprise (2004)' },
              ],
            },
            { field: 'similar', words: 'Amélie', candidates: [] },
          ],
        },
      }}
      notice="regerada"
      refusal="regerar"
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    // One redo, one message (#1407): the notice says who came in, then
    // the Refeito, and neither the toast nor the Cartaz's line says it
    // again.
    const [addition, warnings] = page.getAllByRole('status')
    await expect(page.getAllByText(/^Refeito:/)).toHaveLength(1)
    await expect(within(addition!).getByText(/^Refeito:/)).toBeVisible()
    // One Aviso alone is a line, not a one-item list (#1358), with no
    // heading (#1332).
    await expect(within(warnings!).queryAllByRole('listitem')).toHaveLength(0)
    await expect(warnings!.textContent).toBe('só 2 passaram nas Restrições')
    // The reading as a sentence (#272).
    await expect(addition!.textContent).toContain(
      'Iara entrou na Sessão. O pedido agora é até 1h50. ' +
        'Deixei “Zeca” só como anotação. ' +
        '“Reprise” pode ser Reprise (2011) ou Reprise (2004). Diga qual na próxima vez. ' +
        '“Amélie” não está no Catálogo. ' +
        'Para guardar um gosto, vá à página da Pessoa.',
    )
    await expect(within(addition!).getByRole('link')).toHaveAttribute(
      'href',
      '/pessoas',
    )
    await expect(page.getByRole('alert')).toHaveTextContent(
      SESSIONS.session.refusals.regerar,
    )
  },
}

const LINKS = {
  sessionLink: 'https://cinema.example/participar?sessao=x&chave=y',
  joinCode: 'K7Q2MX',
  voteLink: '/participar/votar?sessao=x&chave=y&presente=bruno',
  nominateLink: '/participar/indicar?sessao=x&chave=y&presente=bruno',
}

const TONIGHT = {
  film: MODEL.films[0]!.id,
  title: MODEL.films[0]!.title,
  reason: null,
  confirmed: false,
  waiting: [] as string[],
  allYes: [] as string[],
}

/** Hoje é este confirmed (#966): the Votos closed, so no Votar, no QR,
 * no Trocar, Já vi nor Enviar; one sentence to tell how it went. */
export const SessionConfirmed: Story = {
  render: () => (
    <SessionScreen
      page={{
        ...PAGE,
        ...LINKS,
        billboard: { ...MODEL, tonight: { ...TONIGHT, confirmed: true } },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Hoje é este' }),
    ).toBeVisible()
    await expect(page.queryByRole('link', { name: 'Votar' })).toBeNull()
    await expect(page.queryByRole('button', { name: 'Enviar' })).toBeNull()
    await expect(page.queryByRole('button', { name: 'Chamar' })).toBeNull()
    await expect(page.queryByRole('button', { name: /^Trocar/u })).toBeNull()
    await expect(page.queryByRole('form', { name: 'Cartaz' })).toBeNull()
    // The films stay, to read.
    await expect(page.getAllByRole('article').length).toBeGreaterThan(0)
    // Nor, in the ⋯ menu, Indicar: it redoes the list.
    await expect(page.queryByText(NOMINATE.invite)).toBeNull()
  },
}

/** A Sessão of one (#966): no Votar nor Votos to wait for, and the words
 * in the singular; Chamar, in the ⋯ (#1533), lets a guest in by the
 * code (#1037), and Surpreenda-me draws there too. */
export const SessionSolo: Story = {
  render: () => (
    <SessionScreen
      page={{
        ...PAGE,
        ...LINKS,
        session: { ...OPEN, attendees: OPEN.attendees.slice(0, 1) },
        billboard: {
          ...MODEL,
          attendees: MODEL.attendees.filter((p) => p.owner),
          tonight: { ...TONIGHT, waiting: ['bruno'] },
        },
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('link', { name: 'Votar' })).toBeNull()
    await expect(page.queryByText(/Voto/u)).toBeNull()
    await expect(page.queryByText('K7Q2MX')).toBeNull()
    await expect(
      page.queryByRole('link', { name: 'Sugerir com os Votos de agora' }),
    ).toBeNull()
    await userEvent.click(
      page.getByRole('button', { name: SESSIONS.session.menu }),
    )
    const menu = within(
      await page.findByRole('dialog', { name: SESSIONS.session.menuTitle }),
    )
    await expect(
      menu.getByRole('link', { name: 'Surpreenda-me' }),
    ).toBeVisible()
    await userEvent.click(menu.getByRole('button', { name: 'Chamar' }))
    const dialog = await page.findByRole('dialog', {
      name: 'Entrem pelo celular',
    })
    await expect(
      within(dialog).getByLabelText('Código da Sessão: K 7 Q 2 M X'),
    ).toBeVisible()
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
  },
}

/** A group's head (#1533): the date, Votar and the ⋯ only; Chamar, in
 * the ⋯, opens the QR, the code and Compartilhar. */
export const SessionInvite: Story = {
  render: () => <SessionScreen page={{ ...PAGE, ...LINKS }} />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const head = within(page.getByRole('banner'))
    await expect(head.queryByText('K7Q2MX')).toBeNull()
    await expect(head.queryByRole('button', { name: 'Chamar' })).toBeNull()
    await expect(
      head.queryByRole('button', { name: 'Compartilhar' }),
    ).toBeNull()
    await userEvent.click(
      head.getByRole('button', { name: SESSIONS.session.menu }),
    )
    const menu = within(
      await page.findByRole('dialog', { name: SESSIONS.session.menuTitle }),
    )
    // Indicar sits in the ⋯ while the Votos are open.
    await expect(menu.getByText(NOMINATE.invite)).toBeVisible()
    await userEvent.click(menu.getByRole('button', { name: 'Chamar' }))
    const dialog = await page.findByRole('dialog', {
      name: 'Entrem pelo celular',
    })
    await expect(
      within(dialog).getByLabelText('Código da Sessão: K 7 Q 2 M X'),
    ).toBeVisible()
    await expect(
      within(dialog).getByRole('button', { name: 'Compartilhar' }),
    ).toBeVisible()
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
  },
}

export const SessionClosed: Story = {
  render: () => (
    <SessionScreen
      page={{
        ...PAGE,
        session: CLOSED,
        billboard: { ...MODEL, open: false },
      }}
    />
  ),
}

/** The tape given back with each comment and what the Cartaz kept of the
 * film (#272). */
export const SessionToldWithComments: Story = {
  render: () => {
    const [seen, ...rest] = TOLD.films
    return (
      <SessionScreen
        page={{
          ...PAGE,
          session: {
            ...CLOSED,
            attendees: OPEN.attendees,
            chosen: { id: seen!.id, title: seen!.title },
          },
          billboard: {
            ...TOLD,
            films: [
              {
                ...seen!,
                reactions: seen!.reactions!.map((r) =>
                  r.person === 'iara' ? { ...r, comment: 'dormiu no meio' } : r,
                ),
                notes: { stars: 4, comments: ['a Iara riu do trailer'] },
              },
              ...rest,
            ],
          },
        }}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const tape = within(canvasElement).getByRole('region', {
      name: 'Sessão contada',
    })
    await expect(tape).toHaveTextContent('“dormiu no meio”')
    await expect(tape).toHaveTextContent('4 de 5 ★')
    await expect(tape).toHaveTextContent('“a Iara riu do trailer”')
    // Telling does not write her Diário: the tape offers it (#973).
    await expect(
      within(tape).getByRole('link', { name: 'Registrar no Diário' }),
    ).toHaveAttribute('href', '/diario?filme=tt9000104#registrar')
  },
}

/** Her Contar came after Iara's (#1287): the Cartaz says who told it and
 * where to change it, not a silent bounce; "Você" when it was her. */
export const SessionToldByAnother: Story = {
  render: () => (
    <SessionScreen
      page={{
        ...PAGE,
        session: { ...CLOSED, attendees: OPEN.attendees, opener: 'iara' },
        billboard: { ...MODEL, open: false },
      }}
      notice="ja-contada"
    />
  ),
  play: async ({ canvasElement }) => {
    const said = within(canvasElement).getByText(
      SESSIONS.session.toldBy('Iara'),
    )
    await expect(said.closest('[role="status"]')).not.toBeNull()
  },
}

export const SessionClosedWithTraktWarning: Story = {
  render: () => (
    <SessionScreen
      page={{
        ...PAGE,
        session: CLOSED,
        billboard: { ...MODEL, open: false },
        warnings: ['O Feedback foi salvo. O envio ao Trakt falhou.'],
      }}
    />
  ),
}

export const SessionUnknown: Story = {
  render: () => <SessionScreen page="unknown" />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { level: 1 })).toHaveTextContent(
      SESSIONS.session.unknown,
    )
    await expect(
      page.getByRole('link', { name: SESSIONS.session.toList }),
    ).toHaveAttribute('href', '/sessoes')
  },
}

const unavailable: Story['play'] = async ({ canvasElement }) => {
  await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
    SESSIONS.unavailable,
  )
}

export const SessionUnavailable: Story = {
  render: () => <SessionScreen page={null} />,
  play: unavailable,
}

/** The Session reads, its Cartaz could not be made. */
export const SessionWithoutCartaz: Story = {
  render: () => <SessionScreen page={{ ...PAGE, billboard: null }} />,
  play: unavailable,
}

export const EditAttendees: Story = {
  render: () => (
    <SessionAttendees
      session={OPEN}
      people={[...OPEN.attendees, { person: 'teo', name: 'Teo', owner: false }]}
    />
  ),
}
