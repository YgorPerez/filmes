import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Icon, InlineIcon, type InlineIconName as IconName } from './icons'
import { dark, light } from './theme-decorators'
import { ThemeFrame, Specimen } from './theme-frame'

export default { title: 'Design system/Icons' } satisfies Meta

const iconsMeta = {
  title: 'Design system/Icon',
  parameters: { axe: true },
  component: Icon,
  args: { name: 'today' },
} satisfies Meta<typeof Icon>

type IconsStory = StoryObj<typeof iconsMeta>

/** Beside a word, hidden from the screen reader. */
export const IconsToday: IconsStory = {
  render: (args) => <iconsMeta.component {...args} />,
  parameters: iconsMeta.parameters,
  args: iconsMeta.args,
  play: async ({ canvasElement }) => {
    const svg = canvasElement.querySelector('svg')
    await expect(svg?.getAttribute('aria-hidden')).toBe('true')
  },
}

export const IconsFilledStar: IconsStory = {
  render: (args) => <iconsMeta.component {...args} />,
  parameters: iconsMeta.parameters,
  args: { ...iconsMeta.args, name: 'star', filled: true },
}

export const IconsDarkExplore: IconsStory = {
  render: (args) => <iconsMeta.component {...args} />,
  parameters: iconsMeta.parameters,
  args: { ...iconsMeta.args, name: 'explore' },
  decorators: [dark],
}

// Every drawn icon, beside its name, as the app always shows them.

const NAMES: readonly IconName[] = [
  'home',
  'film',
  'people',
  'invite',
  'sliders',
  'taste',
  'logout',
  'tools',
  'copy',
  'chart',
  'share',
  'arrow',
  'plus',
  'chevron',
  'upload',
  'check',
  'close',
  'alert',
  'search',
]

const inlineIconMeta = {
  component: InlineIcon,
  args: { name: 'film' },
} satisfies Meta<typeof InlineIcon>

type InlineIconStory = StoryObj<typeof inlineIconMeta>

export const InlineIconOne: InlineIconStory = {
  render: (args) => <inlineIconMeta.component {...args} />,
  args: inlineIconMeta.args,
}

export const InlineIconAll: InlineIconStory = {
  args: inlineIconMeta.args,
  render: () => (
    <ul className="flex flex-col gap-sm">
      {NAMES.map((name) => (
        <li key={name} className="flex items-center gap-sm">
          <InlineIcon name={name} />
          {name}
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByRole('listitem')).toHaveLength(
      NAMES.length,
    )
  },
}

const themeFrameMeta = {
  title: 'Design system/Theme frame',
  parameters: { axe: true },
  component: ThemeFrame,
  args: { theme: 'dark', children: 'A sala escura' },
} satisfies Meta<typeof ThemeFrame>

type ThemeFrameStory = StoryObj<typeof themeFrameMeta>

export const ThemeFrameDark: ThemeFrameStory = {
  render: (args) => <themeFrameMeta.component {...args} />,
  parameters: themeFrameMeta.parameters,
  args: themeFrameMeta.args,
  play: async ({ canvasElement }) => {
    const frame = within(canvasElement).getByText('A sala escura')
    await expect(frame.getAttribute('data-theme')).toBe('dark')
  },
}

export const ThemeFrameLight: ThemeFrameStory = {
  render: (args) => <themeFrameMeta.component {...args} />,
  parameters: themeFrameMeta.parameters,
  args: { ...themeFrameMeta.args, theme: 'light', children: 'O foyer' },
}

// The tokens on one page, in both themes: what the owner approves (#986).

const specimenMeta = {
  title: 'Design system/Specimen',
  component: Specimen,
  parameters: { layout: 'fullscreen', axe: true },
} satisfies Meta<typeof Specimen>

type SpecimenStory = StoryObj<typeof specimenMeta>

export const SpecimenLight: SpecimenStory = {
  render: (args) => <specimenMeta.component {...args} />,
  parameters: specimenMeta.parameters,
  decorators: [light],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText('Poltrona: ação principal, incluído'),
    ).toBeVisible()
    await expect(page.getByText('Ainda Estou Aqui')).toBeVisible()
  },
}

export const SpecimenDark: SpecimenStory = {
  render: (args) => <specimenMeta.component {...args} />,
  parameters: specimenMeta.parameters,
  decorators: [dark],
}
