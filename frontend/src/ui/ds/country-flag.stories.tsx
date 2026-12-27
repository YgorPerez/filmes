import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import { CountryFlag } from './country-flag'
import { dark, light } from './theme-decorators'

/** Countries of today, one that is white and one that is not a rectangle,
 * then those with no flag in the set. */
const COUNTRIES = [
  ['BR', 'Brasil'],
  ['US', 'Estados Unidos'],
  ['JP', 'Japão'],
  ['NP', 'Nepal'],
  ['MX', 'México'],
  ['SA', 'Arábia Saudita'],
  ['XWG', 'Alemanha Ocidental'],
  ['XEU', 'Europa'],
  ['SUHH', 'União Soviética'],
  ['CSHH', 'Tchecoslováquia'],
  ['XWW', 'Mundial'],
] as const

const meta = {
  title: 'Design system/Country flag',
  component: CountryFlag,
  parameters: { axe: true },
  args: { code: 'BR', size: 'row' },
  render: ({ size }) => (
    <ul
      className={`grid gap-4 p-4 text-body-m ${size === 'card' ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}
    >
      {COUNTRIES.map(([code, name]) => (
        <li
          key={code}
          className={
            size === 'row' ? 'flex items-center gap-2' : 'flex flex-col gap-1'
          }
        >
          <CountryFlag code={code} size={size} />
          {name}
        </li>
      ))}
    </ul>
  ),
} satisfies Meta<typeof CountryFlag>

export default meta
type Story = StoryObj<typeof meta>

/** Each country as its flag, or its code when the set has none, and only the
 * name for a screen reader. */
export const Dark: Story = {
  decorators: [dark],
  play: async ({ canvas, canvasElement }) => {
    const files = [...canvasElement.querySelectorAll('img')].map((flag) =>
      flag.getAttribute('src'),
    )
    await expect(files).toEqual(
      ['BR', 'US', 'JP', 'NP', 'MX', 'SA', 'DE', 'EU'].map(
        (flag) => `/flags/${flag}.svg`,
      ),
    )
    for (const code of ['SU', 'CS', 'XWW'])
      await expect(canvas.getByText(code)).toHaveAttribute('aria-hidden')
    await expect(canvas.queryAllByRole('img')).toEqual([])
    const brazil = canvasElement.querySelector('img')!
    await waitFor(() => expect(brazil.naturalWidth).toBeGreaterThan(0))
    await expect(brazil.getBoundingClientRect().width).toBe(30)
  },
}

export const Light: Story = { decorators: [light] }

/** In a grid, over the name. */
export const Tiles: Story = { args: { size: 'tile' }, decorators: [dark] }

/** As wide as a card. */
export const Cards: Story = { args: { size: 'card' }, decorators: [light] }

/** A flag that does not load leaves the code: here, a country the set does
 * not have. */
export const Failed: Story = {
  render: () => (
    <p className="flex items-center gap-2 p-4 text-body-m">
      <CountryFlag code="QQ" /> País sem bandeira
    </p>
  ),
  decorators: [dark],
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('QQ')).toBeVisible()
  },
}

/** Far below the screen, a flag is not asked for. */
export const OnlyWhatShows: Story = {
  render: () => (
    <div>
      <p className="flex gap-2 p-4 text-body-m">
        <CountryFlag code="PT" /> Portugal
      </p>
      <div className="h-[6000px]" />
      <p className="flex gap-2 p-4 text-body-m">
        <CountryFlag code="CL" /> Chile
      </p>
    </div>
  ),
  decorators: [dark],
  play: async ({ canvasElement }) => {
    const [near, far] = canvasElement.querySelectorAll('img')
    await waitFor(() => expect(near!.naturalWidth).toBeGreaterThan(0))
    await expect(far!.complete).toBe(false)
  },
}
