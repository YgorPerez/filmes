import type { Meta, StoryObj } from '@storybook/react-vite'
import { PauseScreen, PlayerPanel } from './finder-player-panel'
import { dark } from './ds/theme-decorators'

const choose = () => undefined

const meta = {
  title: 'Finder/Player panel',
  component: PlayerPanel,
  decorators: [
    dark,
    (Story) => (
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
        <Story />
      </div>
    ),
  ],
  args: {
    onClose: choose,
    groups: [
      {
        label: 'Áudio',
        value: 'pt',
        choices: [
          { value: 'pt', label: 'Português' },
          { value: 'en', label: 'Inglês' },
        ],
        empty: '',
        choose,
      },
      {
        label: 'Legendas',
        value: 'ass0',
        choices: [
          { value: 'off', label: 'Sem legendas' },
          { value: 'en', label: 'Inglês' },
          { value: 'ass0', label: 'Português', note: 'com estilo' },
        ],
        empty: '',
        choose,
      },
      {
        label: 'Fonte',
        value: '1',
        choices: [
          { value: '1', label: 'Fonte 1', note: 'em reprodução' },
          { value: '2', label: 'Fonte 2' },
        ],
        empty: '',
        choose,
      },
    ],
  },
} satisfies Meta<typeof PlayerPanel>
export default meta

export const Choices: StoryObj<typeof meta> = {}

/** A browser that lists no audio track and a source with no subtitle. */
export const Empty: StoryObj<typeof meta> = {
  args: {
    groups: [
      {
        label: 'Áudio',
        value: '',
        choices: [],
        empty: 'O navegador não oferece outras faixas de áudio nesta fonte.',
        choose,
      },
      {
        label: 'Legendas',
        value: '',
        choices: [],
        empty: 'Nenhuma legenda disponível nesta fonte.',
        choose,
      },
    ],
  },
}

export const Paused: StoryObj<typeof meta> = {
  render: () => (
    <PauseScreen
      title="Vila Serena"
      episode="T1E2 · A volta"
      synopsis="Na cidade pequena, a chegada de uma família muda o verão de todos."
    />
  ),
}
