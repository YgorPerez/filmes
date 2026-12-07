// The Sessions list and a Session's page with its Cartaz.
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { CLOSED as TOLD, MODEL } from './billboard.fixture'
import { SessionList, SessionScreen } from './sessions'
import { SessionAttendees } from './session-attendees'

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

export const List: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Nova Sessão' }),
    ).toBeVisible()
    const rows = canvas.getAllByRole('listitem')
    await expect(rows).toHaveLength(3)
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

export const PendingEmpty: Story = {
  args: { sessions: [], pendingOnly: true },
}

/** One orange button: the empty state's (#272). */
export const Empty: Story = {
  args: { sessions: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('link', { name: 'Nova Sessão' })).toBeNull()
    await expect(
      canvas.getByRole('link', { name: 'Pedir filme' }),
    ).toBeVisible()
  },
}

export const ListUnavailable: Story = { args: { sessions: null } }

export const Session: Story = {
  render: () => <SessionScreen page={PAGE} notice="aberta" />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', { level: 1 }),
    ).toHaveTextContent('Sex, 20 nov')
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
}

const LINKS = {
  sessionLink: 'https://cinema.example/participar?sessao=x&chave=y',
  joinCode: 'K7Q2MX',
  voteLink: '/participar/votar?sessao=x&chave=y&presente=bruno',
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
    await expect(page.queryByRole('button', { name: 'Mostrar QR' })).toBeNull()
  },
}

/** A Sessão of one (#966): no Votar, QR nor Votos to wait for, and the
 * words in the singular; one quiet "Chamar alguém" lets a guest in by the
 * code (#1037). */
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
    await expect(page.getByText('Já viu um filme?')).toBeVisible()
    await expect(page.queryByRole('link', { name: 'Votar' })).toBeNull()
    await expect(page.queryByText(/Voto/u)).toBeNull()
    await expect(page.queryByRole('button', { name: 'Mostrar QR' })).toBeNull()
    await expect(page.queryByText('K7Q2MX')).toBeNull()
    await userEvent.click(page.getByRole('button', { name: 'Chamar alguém' }))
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

/** A group's way in, in sight (#1037): Mostrar QR, Compartilhar and the
 * code on one line, and Pessoas and Pedido the whole width under the
 * names, beside Votar. */
export const SessionInvite: Story = {
  render: () => <SessionScreen page={{ ...PAGE, ...LINKS }} />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('button', { name: 'Mostrar QR' })).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Compartilhar' }),
    ).toBeVisible()
    await expect(
      page.getByLabelText('Código da Sessão: K 7 Q 2 M X'),
    ).toBeVisible()
    // Pessoas and Pedido on one row (#1037).
    const people = page.getByRole('link', { name: 'Pessoas' })
    const request = page.getByRole('link', { name: 'Pedido' })
    await expect(people.getBoundingClientRect().top).toBe(
      request.getBoundingClientRect().top,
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
    // Telling does not write her Diário: the tape offers it (#973).
    await expect(
      within(tape).getByRole('link', { name: 'Registrar no Diário' }),
    ).toBeVisible()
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
}

export const SessionUnavailable: Story = {
  render: () => <SessionScreen page={null} />,
}

export const EditAttendees: Story = {
  render: () => (
    <SessionAttendees
      session={OPEN}
      people={[...OPEN.attendees, { person: 'teo', name: 'Teo', owner: false }]}
    />
  ),
}
