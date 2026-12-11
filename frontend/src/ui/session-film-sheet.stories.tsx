// The film's sheet opened from a Session (#1534): the whole film page,
// with the night's actions at the top and "Fatos de cada um", a tab per
// Presente. As the Dono (everyone's tabs), as a guest on the Link (hers
// alone), opened on "Fatos de cada um", reading, and a film that could
// not be read.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FILM_PAGE_SAMPLE } from './film-page.fixture'
import { NeverAgainButton } from './never-again'
import { SessionFilmSheetView } from './session-film-sheet'
import { SESSION_SHEET } from './session-film-sheet.copy'
import { GUEST_DECK, OWNER_DECK } from './session-votes.fixture'
import { WITH_LOGOS } from './watch-providers.fixture'

const [owned] = OWNER_DECK.films
const [guest] = GUEST_DECK.films
if (!owned || !guest) throw new Error('Expected a film in the fixture')

const meta = {
  component: SessionFilmSheetView,
  parameters: { tapTargets: true },
  args: {
    id: FILM_PAGE_SAMPLE.id,
    onClose: () => {},
    presentes: { people: OWNER_DECK.people, sheet: owned.sheet },
    actions: <NeverAgainButton onPress={() => {}} />,
    state: {
      status: 'ready',
      data: { page: FILM_PAGE_SAMPLE, friends: null, providers: WITH_LOGOS },
    },
  },
} satisfies Meta<typeof SessionFilmSheetView>

export default meta

type Story = StoryObj<typeof meta>

const sheetIn = (canvasElement: HTMLElement) =>
  within(within(canvasElement.ownerDocument.body).getByRole('dialog'))

/** The Dono: her own part of the page, and a tab per Presente. */
export const Owner: Story = {
  play: async ({ canvasElement }) => {
    const sheet = sheetIn(canvasElement)
    await expect(
      sheet.getByRole('heading', { name: FILM_PAGE_SAMPLE.title }),
    ).toBeVisible()
    const people = within(
      sheet.getByRole('region', { name: SESSION_SHEET.people }),
    )
    await userEvent.click(people.getByRole('tab', { name: 'Quim' }))
    await expect(people.getByText(SESSION_SHEET.noFact('Quim'))).toBeVisible()
  },
}

/** A guest on the Link, dark over the deck: her own lines, no tabs, and
 * nothing of whoever is logged in. */
export const Guest: Story = {
  args: {
    own: false,
    dark: true,
    presentes: { people: GUEST_DECK.people, sheet: guest.sheet },
  },
  decorators: [dark],
  play: async ({ canvasElement }) => {
    const sheet = sheetIn(canvasElement)
    await expect(sheet.queryByRole('tablist')).toBeNull()
  },
}

/** Opened on "Fatos de cada um", as the Cartaz's card opens it. */
export const OnPeople: Story = {
  args: { section: 'people' },
}

/** While the page reads: the skeleton, the actions and the tabs. */
export const Loading: Story = {
  args: { state: { status: 'loading' } },
}

/** The page could not be read: the actions and the tabs stay. */
export const Failed: Story = {
  args: { state: { status: 'failed' } },
}
