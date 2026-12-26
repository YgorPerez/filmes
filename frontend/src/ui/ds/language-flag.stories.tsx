import type { Meta, StoryObj } from '@storybook/react-vite'
import { languageMark } from '@filmes/finder/language-flags'
import { expect } from 'storybook/test'
import { LanguageMark } from './language-flag'
import { dark, light } from './theme-decorators'

const TAGS = ['pt-BR', 'pt-PT', 'en', 'es', 'es-419', 'de']

const meta = {
  title: 'Design system/Language flag',
  component: LanguageMark,
  parameters: { axe: true },
  args: { mark: languageMark('pt-BR') },
  render: ({ unsure }) => (
    <div className="flex flex-wrap gap-4 p-4 text-body-m">
      {TAGS.map((tag) => (
        <LanguageMark key={tag} mark={languageMark(tag)} unsure={unsure} />
      ))}
    </div>
  ),
} satisfies Meta<typeof LanguageMark>

export default meta
type Story = StoryObj<typeof meta>

/** Every flag is a drawing with its code beside it; German has only the code. */
export const Dark: Story = {
  decorators: [dark],
  play: async ({ canvasElement }) => {
    const flags = [...canvasElement.querySelectorAll('svg')]
    await expect(flags.map((flag) => flag.parentElement?.textContent)).toEqual([
      'PT',
      'PT-PT',
      'EN',
      'ES',
      'LAT',
    ])
    for (const flag of flags)
      await expect(flag.getBoundingClientRect().width).toBeGreaterThan(15)
    await expect(canvasElement).toHaveTextContent('DE')
  },
}

export const Light: Story = { decorators: [light] }

/** Only a guess. */
export const Unsure: Story = { args: { unsure: true }, decorators: [dark] }
