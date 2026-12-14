// @vitest-environment happy-dom
// The Contar of a Sessão of séries (#523): it asks up to which episode
// they watched, starting at the one the night starts at, and says série
// and episódio where it says film.
import { feedbackActionInput } from '#/content/billboard-input'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parseFeedback } from '#/content/feedback-form'
import type { FeedbackPage } from '#/platform/feedback'
import { FEEDBACK } from './feedback.copy'
import { FeedbackScreen } from './feedback'

afterEach(cleanup)

const episode = (episode: string, code: string, title: string) => ({
  episode,
  season: Number(code[1]),
  number: Number(code[3]),
  code,
  title,
})

const PAGE: FeedbackPage = {
  id: '2026-11-20-series',
  date: '2026-11-20',
  request: 'uma série pra começar',
  kind: 'show',
  attendees: [
    { person: 'bruno', name: 'Bruno', owner: true },
    { person: 'iara', name: 'Iara', owner: false },
  ],
  moods: [],
  constraints: [],
  additions: [],
  stars: {},
  earlier: [],
  recommendation: [
    { position: 1, id: 'tt9050701', title: 'Vila Serena' },
    { position: 2, id: 'tt9050703', title: 'Estação Norte' },
  ],
  satisfaction: [],
  shows: {
    tt9050701: {
      episodes: [
        episode('tt9050711', 'T1E1', 'Chegada'),
        episode('tt9050712', 'T1E2', 'A Maré Volta'),
        episode('tt9050713', 'T2E1', 'Inverno'),
      ],
      start: 'tt9050712',
    },
    tt9050703: {
      episodes: [episode('tt9050731', 'T1E1', 'Plataforma 1')],
      start: 'tt9050731',
    },
  },
}

const posted = () =>
  parseFeedback(
    feedbackActionInput.read(
      new FormData(
        screen.getByRole('form', {
          name: FEEDBACK.form.label,
        }) as HTMLFormElement,
      ),
    ),
  )

describe('the Contar of a Sessão of séries', () => {
  it('asks up to which episode, from the one the night starts at', async () => {
    render(<FeedbackScreen session={PAGE.id} page={PAGE} />)
    const user = userEvent.setup()

    await user.click(screen.getByRole('radio', { name: /Vila Serena/ }))
    const select = screen.getByRole('combobox', {
      name: FEEDBACK.show.episodeLabel,
    })
    expect(
      [...(select as HTMLSelectElement).options].map((o) => o.text),
    ).toEqual(['T1E2 · A Maré Volta', 'T2E1 · Inverno'])
    expect(posted()).toEqual({
      ok: { film: 'tt9050701', reactions: [], upTo: 'tt9050712' },
    })

    await user.selectOptions(select, 'tt9050713')
    expect(posted()).toMatchObject({ ok: { upTo: 'tt9050713' } })
    expect(screen.getByText(FEEDBACK.show.other)).toBeTruthy()
    expect(screen.getByText(FEEDBACK.show.reactionsLead(false))).toBeTruthy()
  })

  it('a correction comes with the episode told', () => {
    render(
      <FeedbackScreen
        session={PAGE.id}
        page={PAGE}
        film="tt9050701"
        upTo="tt9050713"
        correcting
      />,
    )

    expect(posted()).toMatchObject({
      ok: { film: 'tt9050701', upTo: 'tt9050713', correct: true },
    })
  })

  it('says série in a refusal about the title', () => {
    render(<FeedbackScreen session={PAGE.id} page={PAGE} refusal="filme" />)

    expect(screen.getByText(FEEDBACK.show.refusals.filme)).toBeTruthy()
  })

  it('a film Sessão asks no episode', () => {
    const { kind: _, shows: __, ...films } = PAGE
    render(<FeedbackScreen session={PAGE.id} page={films} film="tt9050701" />)

    expect(
      screen.queryByRole('combobox', { name: FEEDBACK.show.episodeLabel }),
    ).toBeNull()
    expect(posted()).toEqual({ ok: { film: 'tt9050701', reactions: [] } })
  })
})
