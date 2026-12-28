import type { Meta, StoryObj } from '@storybook/react-vite'
import { useLayoutEffect, type ReactNode } from 'react'
import { expect, within } from 'storybook/test'
import { MODEL } from '../billboard.fixture'
import { VoteScreen } from '../session-votes'
import { GuestFrame } from './guest-frame.fixture'
import { LINK, LINK_KEY, LINK_SESSION } from './guest-samples.fixture'
import { onScreen } from './screen.fixture'

// `/participar/votar`, the group swipe of the link (#182): Iara's round over
// tonight's three films, past the tutorial.

const QUERY = `sessao=${LINK_SESSION}&chave=${LINK_KEY}&presente=iara`
const DECK = LINK.films.map((film) => ({ ...film, sheet: null }))

const REASONED = LINK.films.map((film) => ({
  ...film,
  sheet: {
    ...MODEL.films[0]!,
    predictedRatings: [],
    reasons: [
      {
        person: 'iara',
        reasons: [
          {
            text: 'Você deu nota a 3 filmes de Helena Prado: média 9,0, 1,5 acima da sua média.',
            against: false,
            weight: 0.5,
            source: 'Wikidata',
            details: [],
            picture: null,
          },
        ],
      },
    ],
  },
}))

export default {
  title: 'Screens/ParticiparVotar',
  component: VoteScreen,
  ...onScreen(`/participar/votar?${QUERY}`, 'none'),
  args: {
    deck: {
      version: LINK.version,
      left: LINK.left,
      films: DECK,
      round: DECK,
      people: [...MODEL.attendees],
      tutorial: false,
      moods: MODEL.moodChoices,
    },
    search: { sessao: LINK_SESSION, chave: LINK_KEY, presente: 'iara' },
    home: `/participar?${QUERY}`,
    owner: 'Bruno',
    questions: `/participar/perguntas?${QUERY}`,
    voter: { name: 'Iara', initial: 'I', color: 2 },
  },
  render: (args) => (
    <GuestFrame>
      <VoteScreen {...args} />
    </GuestFrame>
  ),
} satisfies Meta<typeof VoteScreen>

export const Web: StoryObj<typeof VoteScreen> = {}

/** Under the title, her first reason with her numbers (#3826). */
export const Reason: StoryObj<typeof VoteScreen> = {
  args: {
    deck: {
      version: LINK.version,
      left: LINK.left,
      films: REASONED,
      round: REASONED,
      people: [...MODEL.attendees],
      tutorial: false,
      moods: MODEL.moodChoices,
    },
  },
  play: async ({ canvasElement }) => {
    // The card behind is out of the reader's sight.
    const card = await within(canvasElement).findByRole('article')
    await expect(
      within(card).getByText(/média 9,0, 1,5 acima da sua/u),
    ).toBeVisible()
  },
}

/** Presses the arrow in the commit that puts the card up, before the browser
 * paints it: the soonest she can answer it. */
function PressedAtOnce({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    )
  }, [])
  return children
}

/** The arrows answer from the frame that shows the card (#3279). */
export const FirstKey: StoryObj<typeof VoteScreen> = {
  render: (args) => (
    <GuestFrame>
      <PressedAtOnce>
        <VoteScreen {...args} />
      </PressedAtOnce>
    </GuestFrame>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Título 2 de 3'),
    ).toBeVisible()
  },
}

/** A list that could not be redone: what became of her Votos, and the way
 * back over the title. */
export const Stuck: StoryObj<typeof VoteScreen> = {
  args: {
    search: {
      sessao: LINK_SESSION,
      chave: LINK_KEY,
      presente: 'iara',
      erro: 'regerar',
    },
  },
}

/** No list to vote on: the same way back, in the same place. */
export const NoList: StoryObj<typeof VoteScreen> = {
  args: { deck: null },
}
