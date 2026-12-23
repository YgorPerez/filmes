import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import { WhyLines } from './film-reasons'
import { FILM_PAGE } from './screens/title-samples.fixture'

// "Por que" on the title page (#2974): her Nota prevista, how it came about,
// and every line of her Evidência by elo.

const viewer = FILM_PAGE.viewer!

const meta = {
  title: 'Title page/Reasons',
  component: WhyLines,
  decorators: [dark],
  args: { viewer },
} satisfies Meta<typeof WhyLines>
export default meta
type Story = StoryObj<typeof meta>

export const OneLine: Story = {}

/** Past the first lines, the rest folds. */
export const ManyLines: Story = {
  args: {
    viewer: {
      ...viewer,
      lines: [
        ...viewer.lines,
        ...['Marta Lume', 'Caio Pena', 'Rui Valença', 'Ana Serra'].map(
          (name) => ({
            strength: 'weak' as const,
            text: `com ${name}, de um filme que você viu`,
            source: 'Wikidata',
            against: false,
          }),
        ),
        {
          strength: 'strong',
          text: 'você já viu este filme',
          source: 'filmes',
          against: true,
        },
      ],
    },
  },
}
