import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { ReasonImages } from '@filmes/finder/reason-images'
import { dark } from './ds/theme-decorators'
import { WhyLines } from './film-reasons'
import {
  FILM_PAGE,
  MORE_REASONS,
  REASONS_AGAINST,
  REASONS_FOR,
} from './screens/title-samples.fixture'

// Her reasons on the title page (#3825): three of a side in sight and the
// rest folded, a title only over a side that has one, then her Nota prevista.

const viewer = FILM_PAGE.viewer!
const WILL = 'Por que você vai gostar'
const MAY_NOT = 'Por que você pode não gostar'

const withReasons = (reasons: typeof viewer.reasons) => ({
  viewer: { ...viewer, reasons },
})

const meta = {
  title: 'Title page/Reasons',
  component: WhyLines,
  decorators: [dark],
  parameters: { axe: true, tapTargets: true },
  args: { viewer },
} satisfies Meta<typeof WhyLines>
export default meta
type Story = StoryObj<typeof meta>

const sizes = (cards: readonly Element[]) =>
  new Set(cards.map((card) => card.getBoundingClientRect().height)).size

export const Three: Story = {
  play: async ({ canvas }) => {
    const list = within(canvas.getByRole('list', { name: WILL }))
    const [face, posters, stated, ...rest] = list.getAllByRole('button')
    await expect(rest).toHaveLength(0)
    await expect(sizes([face!, posters!, stated!])).toBe(1)
    await expect(face!.querySelectorAll('img')).toHaveLength(1)
    await expect(posters!.querySelectorAll('img')).toHaveLength(1)
    // What she stated of an actor has his face too.
    await expect(stated!.querySelectorAll('img')).toHaveLength(1)
    // The card is the sentence and its source: nothing says what it weighs.
    await expect(posters).toHaveAccessibleName(
      'Você deu 9 a Ponte Aérea (2016); das 1.204 pessoas que deram 8 ou mais a ele, 64% fizeram o mesmo com este. Fonte: MovieLens',
    )
    await expect(canvas.queryByText(MAY_NOT)).toBeNull()
    await expect(canvas.queryByText(/^Mais \d/)).toBeNull()
  },
}

/** The card opens the whole reason, with what it joins, and takes the focus
 * back. */
export const Opened: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const card = canvas.getByRole('button', { name: /6 filmes com Marta Lume/ })
    await expect(card).toHaveTextContent('Ver de onde vem')
    await userEvent.click(card)
    const page = within(canvasElement.ownerDocument.body)
    const whole = within(
      await page.findByRole('dialog', { name: 'O motivo inteiro' }),
    )
    await expect(
      whole.getByRole('region', { name: 'De onde vem' }),
    ).toHaveTextContent('Fonte: letterboxd-2026-11-02.zip')
  },
}

const LONG =
  'Você deu nota a 12 filmes da série As Extraordinárias Viagens do Capitão Anselmo pelos Mares do Sul e pelas Ilhas que Nenhum Mapa Mostra: média 9,1, 1,6 acima da sua média, e o último deles foi o que você mais recomendou aos seus amigos.'

/** A sentence longer than its card: the card keeps the size of the others and
 * opens it whole. */
export const LongSentence: Story = {
  args: withReasons([{ ...REASONS_FOR[1]!, text: LONG }, REASONS_FOR[2]!]),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const cards = within(canvas.getByRole('list', { name: WILL })).getAllByRole(
      'button',
    )
    await expect(sizes(cards)).toBe(1)
    await userEvent.click(cards[0]!)
    const page = within(canvasElement.ownerDocument.body)
    const whole = await page.findByRole('dialog', { name: 'O motivo inteiro' })
    const sentence = whole.querySelector('p')!
    await expect(sentence).toHaveTextContent(LONG)
    await expect(sentence.scrollHeight).toBeLessThanOrEqual(
      sentence.clientHeight + 1,
    )
  },
}

export const MoreThanThree: Story = {
  args: withReasons([...REASONS_FOR, ...MORE_REASONS, ...REASONS_AGAINST]),
  play: async ({ canvas, userEvent }) => {
    const last = canvas.getByText(/também com Ana Serra/)
    await expect(last).not.toBeVisible()
    await userEvent.click(canvas.getByText('Mais 2 motivos'))
    await expect(last).toBeVisible()
    // Her photo does not load: the title Bruno rated takes its place.
    await waitFor(() =>
      expect(last.closest('button')!.querySelector('img')).toHaveAttribute(
        'width',
        '185',
      ),
    )
    // People of similar taste are neither one face nor a film.
    const alike = canvas.getByRole('button', { name: /gosto parecido/ })
    await expect(alike.querySelector('img')).toBeNull()
    const against = canvas.getByRole('region', { name: MAY_NOT })
    await expect(against).toHaveTextContent('4,5 abaixo da sua média')
    // The posters the sentence does not name are in words.
    await expect(
      within(against).getByRole('button', {
        name: /Entre eles, Faróis do Norte 2 \(2011\), Faróis do Norte \(2009\) e Faróis do Norte 3 \(2013\)\./,
      }),
    ).toBeVisible()
  },
}

/** TMDB is out: each card has the icon of what it comes from. */
export const NoImages: Story = {
  args: withReasons([REASONS_FOR[0]!, REASONS_FOR[1]!, MORE_REASONS[0]!]),
  decorators: [
    (Story) => (
      <ReasonImages value={() => 'data:,'}>
        <Story />
      </ReasonImages>
    ),
  ],
  play: async ({ canvas }) => {
    const list = canvas.getByRole('list', { name: WILL })
    await waitFor(() => expect(list.querySelector('img')).toBeNull())
    const cards = within(list).getAllByRole('button')
    await expect(sizes(cards)).toBe(1)
  },
}

export const OnlyAgainst: Story = {
  args: withReasons(REASONS_AGAINST),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading', { name: MAY_NOT })).toBeVisible()
    await expect(canvas.queryByText(WILL)).toBeNull()
  },
}

/** Her Nota prevista has a title of its own. */
export const NoReasons: Story = {
  args: withReasons([]),
  play: async ({ canvas }) => {
    await expect(
      canvas.getAllByRole('heading').map((title) => title.textContent),
    ).toEqual(['Nota prevista'])
  },
}

/** On a title she has seen. */
export const Seen: Story = {
  args: {
    viewer: {
      ...viewer,
      seen: { date: '2026-11-02', source: 'filmes' },
      predicted: null,
      reasons: [...REASONS_FOR, ...REASONS_AGAINST],
    },
  },
}
