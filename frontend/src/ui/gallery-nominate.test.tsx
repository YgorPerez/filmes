// @vitest-environment happy-dom
// The Galeria's Indicação (#567): a poster's "…" menu lists the open
// Sessions where she is a Presente, nominating posts the Session and the
// film, and the reply (entered, already on the list, refused with the
// reason) shows at the foot of the screen. With no open Session, the menu
// offers a new one like the film.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type {
  NominateAnswer,
  NominationSession,
} from '#/content/gallery-nominate'
import type { SeenAnswer } from '#/content/gallery-seen'
import type { GalleryView } from '#/platform/gallery'
import { GalleryScreen } from './gallery'
import { GALLERY_OPTIONS } from './gallery.fixture'

afterEach(cleanup)

const GALLERY: GalleryView = {
  films: [
    {
      id: 'tt9000104',
      title: 'As Horas Lentas',
      year: 2021,
      rating: null,
      poster: null,
      seen: null,
      watchlist: null,
    },
  ],
  total: 1,
  more: false,
  options: GALLERY_OPTIONS,
}

const SESSIONS: NominationSession[] = [
  { id: '2026-11-20-a', date: '2026-11-20', others: ['Iara', 'Teo'] },
  { id: '2026-11-18-b', date: '2026-11-18', others: [] },
]

const poster = () =>
  screen.getByRole('list', { name: 'Filmes' }).querySelector('li')!

const answering = (answer: NominateAnswer) =>
  vi.fn<(form: FormData) => Promise<NominateAnswer>>().mockResolvedValue(answer)

const screenWith = (
  sessions: NominationSession[],
  sendNominate?: ReturnType<typeof answering>,
) =>
  render(
    <GalleryScreen
      gallery={GALLERY}
      search={{}}
      sendSeen={vi.fn<(form: FormData) => Promise<SeenAnswer>>()}
      sessions={sessions}
      sendNominate={sendNominate}
    />,
  )

const nominateTo = async (name: RegExp) => {
  await userEvent.click(within(poster()).getByText('Mais ações'))
  await userEvent.click(within(poster()).getByRole('button', { name }))
}

describe('the Galeria’s Indicação', () => {
  it('posts the Session and the film and says it entered', async () => {
    const send = answering({ nominated: 'entrou' })
    screenWith(SESSIONS, send)

    await nominateTo(/sex, 20 nov com Iara e Teo$/)

    const form = send.mock.calls[0]![0]
    expect([...form.entries()]).toEqual([
      ['sessao', '2026-11-20-a'],
      ['filme', 'tt9000104'],
    ])
    expect(screen.getByRole('status').textContent).toBe(
      'As Horas Lentas entrou na Sessão.',
    )
  })

  it('says a film already on the list was nominated anyway', async () => {
    screenWith(SESSIONS, answering({ nominated: 'na-lista' }))

    await nominateTo(/qua, 18 nov$/)

    expect(screen.getByRole('status').textContent).toBe(
      'As Horas Lentas já estava na lista da Sessão; agora diz que você indicou.',
    )
  })

  it('says why the engine refused it', async () => {
    screenWith(
      SESSIONS,
      answering({ refused: 'As Horas Lentas tem o Veto de Iara (terror)' }),
    )

    await nominateTo(/sex, 20 nov/)

    expect(screen.getByRole('status').textContent).toBe(
      'Não entrou: As Horas Lentas tem o Veto de Iara (terror).',
    )
  })

  it('says a failure', async () => {
    screenWith(SESSIONS, answering({ error: 'sessao' }))

    await nominateTo(/sex, 20 nov/)

    expect(screen.getByRole('status').textContent).toBe(
      'Esta Sessão não está mais aberta para você indicar.',
    )
  })

  it('offers a new Session like the film when none is open', async () => {
    screenWith([], answering({ nominated: 'entrou' }))

    await userEvent.click(within(poster()).getByText('Mais ações'))

    expect(
      within(poster())
        .getByRole('link', { name: 'Nova Sessão com este' })
        .getAttribute('href'),
    ).toBe('/sessoes/nova?parecido=tt9000104')
    expect(within(poster()).queryByText('Indicar para a Sessão')).toBeNull()
  })

  it('has no Session rows before the script can post', async () => {
    screenWith(SESSIONS)

    await userEvent.click(within(poster()).getByText('Mais ações'))

    expect(within(poster()).queryByText('Indicar para a Sessão')).toBeNull()
  })
})
