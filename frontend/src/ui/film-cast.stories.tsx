import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import { PageCast } from './film-cast'
import { FILM_PAGE } from './screens/title-samples.fixture'

// Elenco, a tab of the title page (#2975): every face at once.

const [marta, caio] = FILM_PAGE.details.cast

const meta = {
  title: 'Title page/Elenco',
  component: PageCast,
  decorators: [dark],
  args: {
    cast: Array.from({ length: 14 }, (_, n) => ({
      ...(n % 2 ? marta! : caio!),
      id: `Q90000${n}`,
      character: n % 3 ? 'Ilda' : 'A vizinha do farol, que nunca dorme',
    })),
  },
} satisfies Meta<typeof PageCast>
export default meta

export const Cast: StoryObj<typeof meta> = {}
