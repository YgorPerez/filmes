import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Halves } from './halves'
import { PageHead, PageHeader } from './page-header'
import { Screen } from './page-head'
import { Panel } from './panel'
import { ScreenBackLink } from './screen-back-link'
import { dark, light } from './theme-decorators'
import { buttonClass } from './button-class'
import { LinkList } from './link-list'
import { TabBar } from './tab-bar'

export default { title: 'Design system/PageHead' } satisfies Meta

// A screen's title, with and without the lead.

const pageHeadMeta = {
  component: PageHead,
  args: { title: 'Pessoas' },
} satisfies Meta<typeof PageHead>

type PageHeadStory = StoryObj<typeof pageHeadMeta>

export const PageHeadWithLead: PageHeadStory = {
  render: (args) => <pageHeadMeta.component {...args} />,
  args: {
    ...pageHeadMeta.args,
    lead: 'Quem assiste com você: o gosto de cada um entra na conta.',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', { name: 'Pessoas' }),
    ).toBeVisible()
  },
}

export const PageHeadTitleOnly: PageHeadStory = {
  render: (args) => <pageHeadMeta.component {...args} />,
  args: pageHeadMeta.args,
}

const pageHeaderMeta = {
  title: 'Design system/Page header',
  component: PageHeader,
  args: {
    title: 'Lançamentos',
    lead: 'Nos cinemas e estreando nos próximos três meses.',
    back: { href: '#explorar', label: 'Explorar' },
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof PageHeader>

type PageHeaderStory = StoryObj<typeof pageHeaderMeta>

/** The way back leads to the tab's landing; the title is the page's one
 * heading. */
export const PageHeaderWithBack: PageHeaderStory = {
  render: (args) => <pageHeaderMeta.component {...args} />,
  parameters: pageHeaderMeta.parameters,
  decorators: pageHeaderMeta.decorators,
  args: pageHeaderMeta.args,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('link', { name: 'Explorar' })).toHaveAttribute(
      'href',
      '#explorar',
    )
    await expect(
      page.getByRole('heading', { level: 1, name: 'Lançamentos' }),
    ).toBeVisible()
  },
}

export const PageHeaderDark: PageHeaderStory = {
  render: (args) => <pageHeaderMeta.component {...args} />,
  parameters: pageHeaderMeta.parameters,
  args: pageHeaderMeta.args,
  decorators: [dark],
}

/** A long name, with a count beside it. */
export const PageHeaderLongTitle: PageHeaderStory = {
  render: (args) => <pageHeaderMeta.component {...args} />,
  parameters: pageHeaderMeta.parameters,
  decorators: pageHeaderMeta.decorators,
  args: {
    ...pageHeaderMeta.args,
    title: 'Apichatpong Weerasethakul',
    lead: undefined,
    aside: <span className="text-caption text-fg-2">12 filmes</span>,
  },
}

const screenMeta = {
  title: 'Design system/Screen',
  component: Screen,
  args: {
    title: 'Listas',
    lead: 'Filmes que você junta para ver depois ou mostrar a alguém.',
    back: { href: '#voce', label: 'Você' },
    actions: (
      <a href="#nova" className={buttonClass({ variant: 'secondary' })}>
        Nova lista
      </a>
    ),
    children: (
      <LinkList
        items={[
          { href: '#terror', label: 'Terror de domingo', hint: '12 filmes' },
          { href: '#natal', label: 'Natal', hint: '4 filmes' },
        ]}
      />
    ),
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof Screen>

type ScreenStory = StoryObj<typeof screenMeta>

/** The way back is a link to the tab's landing, above the title. */
export const ScreenWithBack: ScreenStory = {
  render: (args) => <screenMeta.component {...args} />,
  parameters: screenMeta.parameters,
  decorators: screenMeta.decorators,
  args: screenMeta.args,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('link', { name: 'Você' })).toHaveAttribute(
      'href',
      '#voce',
    )
    await expect(
      page.getByRole('heading', { level: 1, name: 'Listas' }),
    ).toBeVisible()
  },
}

export const ScreenDark: ScreenStory = {
  render: (args) => <screenMeta.component {...args} />,
  parameters: screenMeta.parameters,
  args: screenMeta.args,
  decorators: [dark],
}

/** The wide column, with no action. */
export const ScreenWide: ScreenStory = {
  render: (args) => <screenMeta.component {...args} />,
  parameters: screenMeta.parameters,
  decorators: screenMeta.decorators,
  args: { ...screenMeta.args, wide: true, actions: undefined },
}

/** From 900px the title stands at the left and the content starts level with
 * it (#2962); on a phone it follows. */
export const ScreenBeside: ScreenStory = {
  // The height of the shell's bar, which the title stays under.
  render: (args) => (
    <div className="pt-16">
      <screenMeta.component {...args} />
    </div>
  ),
  parameters: screenMeta.parameters,
  decorators: screenMeta.decorators,
  args: { ...screenMeta.args, beside: true, actions: undefined },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const title = page.getByRole('heading', { level: 1 })
    const list = page.getByRole('list').getBoundingClientRect()
    const box = title.getBoundingClientRect()
    if (window.innerWidth >= 900) {
      await expect(list.left).toBeGreaterThan(box.right)
      await expect(Math.abs(list.top - box.top)).toBeLessThan(4)
    } else await expect(list.top).toBeGreaterThan(box.bottom)
  },
}

/** Two halves of whole sections, one column on a phone. */
export const ScreenInHalves: ScreenStory = {
  render: (args) => <screenMeta.component {...args} />,
  parameters: screenMeta.parameters,
  decorators: screenMeta.decorators,
  args: {
    ...screenMeta.args,
    children: (
      <Halves
        left={
          <Panel id="audio" title="Áudio">
            <p>O idioma que toca primeiro.</p>
          </Panel>
        }
        right={
          <Panel id="legendas" title="Legendas">
            <p>O primeiro idioma disponível.</p>
          </Panel>
        }
      />
    ),
  },
}

const panelMeta = {
  title: 'Design system/Panel',
  component: Panel,
  args: {
    id: 'dados',
    title: 'Seus dados',
    aside: '3 arquivos',
    lead: 'Tudo o que o app guarda sobre você, num arquivo só.',
    children: (
      <a href="#baixar" className={buttonClass({ variant: 'secondary' })}>
        Baixar meus dados
      </a>
    ),
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof Panel>

type PanelStory = StoryObj<typeof panelMeta>

/** The panel is a region named by its title. */
export const PanelTitled: PanelStory = {
  render: (args) => <panelMeta.component {...args} />,
  parameters: panelMeta.parameters,
  decorators: panelMeta.decorators,
  args: panelMeta.args,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('region', { name: 'Seus dados' })).toBeVisible()
    await expect(page.getByText('3 arquivos')).toBeVisible()
  },
}

export const PanelDark: PanelStory = {
  render: (args) => <panelMeta.component {...args} />,
  parameters: panelMeta.parameters,
  args: panelMeta.args,
  decorators: [dark],
}

const HREFS = {
  today: '#hoje',
  explore: '#explorar',
  sessions: '#sessoes',
  friends: '#amigos',
  you: '#voce',
}

const tabBarMeta = {
  title: 'Design system/Tab bar',
  component: TabBar,
  args: { current: 'today', hrefs: HREFS },
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof TabBar>

type TabBarStory = StoryObj<typeof tabBarMeta>

/** Five places; the current one is marked for the screen reader too. */
export const TabBarToday: TabBarStory = {
  render: (args) => <tabBarMeta.component {...args} />,
  parameters: tabBarMeta.parameters,
  decorators: tabBarMeta.decorators,
  args: tabBarMeta.args,
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Principal',
    })
    const links = within(within(nav).getByRole('list')).getAllByRole('link')
    await expect(links.map((l) => l.textContent)).toEqual([
      'Início',
      'Explorar',
      'Sessões',
      'Amigos',
      'Você',
    ])
    await expect(
      within(nav).getByRole('link', { name: 'Início' }),
    ).toHaveAttribute('aria-current', 'page')
  },
}

export const TabBarExploreDark: TabBarStory = {
  render: (args) => <tabBarMeta.component {...args} />,
  parameters: tabBarMeta.parameters,
  args: { ...tabBarMeta.args, current: 'explore' },
  decorators: [dark],
}

/** A screen outside the five marks none. */
export const TabBarNoneCurrent: TabBarStory = {
  render: (args) => <tabBarMeta.component {...args} />,
  parameters: tabBarMeta.parameters,
  decorators: tabBarMeta.decorators,
  args: { ...tabBarMeta.args, current: undefined },
}

const watcher = (person: string, name: string, color: number) => ({
  person,
  name,
  avatar: { initial: name[0]!, color },
})
const ANA = watcher('ana', 'Ana', 1)

/** On a phone the face of who watches is Você's icon (#3685); the tab keeps
 * its name. From 900px the face is the bar's end. */
export const TabBarFace: TabBarStory = {
  render: (args) => <tabBarMeta.component {...args} />,
  parameters: tabBarMeta.parameters,
  decorators: tabBarMeta.decorators,
  args: { ...tabBarMeta.args, viewers: [ANA] },
  play: async ({ canvasElement }) => {
    const you = within(canvasElement).getByRole('link', { name: 'Você' })
    const phone = !window.matchMedia('(min-width: 900px)').matches
    const face = within(you).getByText('A')
    const icon = you.querySelector('svg')!
    if (phone) {
      await expect(face).toBeVisible()
      await expect(icon).not.toBeVisible()
    } else {
      await expect(face).not.toBeVisible()
      await expect(icon).toBeVisible()
    }
  },
}

/** A group: up to three faces, one over the other. */
export const TabBarGroup: TabBarStory = {
  ...TabBarFace,
  args: {
    ...tabBarMeta.args,
    current: 'you',
    viewers: [ANA, watcher('iara', 'Iara', 2), watcher('teo', 'Teo', 3)],
  },
}

const backLinkMeta = {
  component: ScreenBackLink,
  args: { back: { href: '/sessoes', label: 'Sessões' } },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof ScreenBackLink>

/** The way back, by the name of the place it leads to. */
export const BackLink: StoryObj<typeof backLinkMeta> = {
  render: (args) => <backLinkMeta.component {...args} />,
  parameters: backLinkMeta.parameters,
  decorators: backLinkMeta.decorators,
  args: backLinkMeta.args,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Sessões' }),
    ).toHaveAttribute('href', '/sessoes')
  },
}
