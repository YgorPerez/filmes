import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps, ReactNode } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import type { SourceDetail } from '@filmes/finder/source-details'
import FinderPlayer from './finder-player'
import { useWait } from './player-loading'
import clip from '../../e2e/fixture.webm?url'
import { profile, storyPlayer } from './player.fixture'
import { dark } from './ds/theme-decorators'
import { wholeBar } from './player-device.fixture'

// Qualidade (#3652): the button that says the quality playing now, and its panel with the exact qualities the title has.

function Player(props: Omit<ComponentProps<typeof FinderPlayer>, 'wait'>) {
  return <FinderPlayer {...props} wait={useWait()} />
}

const GB = 1024 ** 3
const file = (
  next: number,
  resolution: number,
  size: number,
  audio = ['pt-BR'],
): SourceDetail => ({
  next,
  fileId: String(next),
  resolution,
  size: size * GB,
  audio,
})

const chose = fn(() => Promise.resolve())
const player = { ...storyPlayer, chooseQuality: chose }
const source = {
  url: clip,
  next: 1,
  sources: [1, 2, 3, 4, 5],
  sourceDetails: [
    file(1, 1080, 8.2),
    file(2, 1080, 3.1),
    file(3, 720, 1.4),
    file(4, 2160, 22.5, ['en']),
    file(5, 480, 0.7),
  ],
  // Nothing at 480p plays here.
  failed: ['5'],
}

const meta = {
  title: 'Finder/Quality',
  component: Player,
  decorators: [
    (Story: () => ReactNode) => (
      <div className="max-w-[960px]">
        <Story />
      </div>
    ),
    dark,
  ],
  parameters: { axe: true },
  beforeEach: () => {
    chose.mockClear()
    return wholeBar()
  },
  args: {
    film: 'story',
    player,
    source,
    profile,
    details: { title: 'Vila Serena' },
  },
} satisfies Meta<typeof Player>
export default meta
type Story = StoryObj<typeof meta>

/** The player's own bar, once the loading screen's left. */
const bar = async (canvas: HTMLElement) =>
  within(
    await within(canvas).findByRole(
      'group',
      { name: 'Controles' },
      { timeout: 10_000 },
    ),
  )

/** Opens Qualidade from the bar, whose button says what plays. */
async function open(canvas: HTMLElement, now: string) {
  const row = await bar(canvas)
  const button = await row.findByRole('button', { name: 'Qualidade: ' + now })
  await expect(button).toHaveTextContent(now)
  await userEvent.click(button)
  const list = within(
    await within(document.body).findByRole('dialog', { name: 'Qualidade' }),
  )
  return { button, list }
}

const lines = (radios: HTMLElement[]) =>
  radios.map((radio) => radio.closest('label')?.textContent)

export const Automatic: Story = {
  play: async ({ canvasElement }) => {
    const { button, list } = await open(canvasElement, '1080p')
    await expect(lines(list.getAllByRole('radio'))).toEqual([
      'Automáticaagora em 1080p',
      '4Ksó em inglês22,5 GB',
      '1080p8,2 GB',
      '720p1,4 GB',
    ])
    await expect(list.getByRole('radio', { name: /Automática/ })).toHaveFocus()
    await userEvent.click(list.getByRole('radio', { name: /720p/ }))
    await expect(chose).toHaveBeenLastCalledWith(720, false)
    // The language is told, so the play may leave hers.
    await userEvent.click(list.getByRole('radio', { name: /4K/ }))
    await expect(chose).toHaveBeenLastCalledWith(2160, true)
    await userEvent.keyboard('{Escape}')
    await expect(button).toHaveFocus()
  },
}

/** Every source is one page further, and back is the way it came. */
export const AllSources: Story = {
  play: async ({ canvasElement }) => {
    const { list } = await open(canvasElement, '1080p')
    await userEvent.click(
      list.getByRole('button', { name: 'Ver todas as fontes (5)' }),
    )
    const page = within(document.body)
    const sources = within(await page.findByRole('dialog', { name: 'Fonte' }))
    await expect(sources.getAllByRole('radio')).toHaveLength(5)
    await userEvent.click(
      sources.getByRole('button', { name: 'Voltar ao menu' }),
    )
    const back = within(await page.findByRole('dialog', { name: 'Qualidade' }))
    await expect(
      back.getByRole('button', { name: /^Ver todas as fontes/ }),
    ).toHaveFocus()
  },
}

/** One she picked; Automática lets it go. */
export const Picked: Story = {
  args: {
    player: { ...player, pickedQuality: 720 },
    source: { ...source, next: 3 },
  },
  play: async ({ canvasElement }) => {
    const { list } = await open(canvasElement, '720p')
    await expect(list.getByRole('radio', { name: /720p/ })).toHaveFocus()
    await userEvent.click(list.getByRole('radio', { name: 'Automática' }))
    await expect(chose).toHaveBeenLastCalledWith(undefined, undefined)
  },
}

/** Opções no longer has Fonte nor Qualidade. */
export const OptionsWithoutThem: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      (await bar(canvasElement)).getByRole('button', { name: 'Opções' }),
    )
    const menu = within(
      await within(document.body).findByRole('dialog', { name: 'Opções' }),
    )
    await expect(
      menu.getByRole('button', { name: /^Velocidade/ }),
    ).toBeVisible()
    await expect(
      menu.queryByRole('button', { name: /^(Fonte|Qualidade)/ }),
    ).toBeNull()
  },
}

/** The card's frame on a 360 px phone: the button is one of the seven of an
 * episode's bar, whose Episódios is in Opções (#3780). */
export const NarrowCard: Story = {
  decorators: [
    (Story: () => ReactNode) => (
      <div className="w-[328px]">
        <Story />
      </div>
    ),
  ],
  args: {
    advance: () => undefined,
    episode: { episodeId: 'tt9000601', season: 1, episode: 2, code: 'T1E2' },
    source: {
      ...source,
      nextEpisode: {
        episode: 'tt9000602',
        season: 1,
        number: 3,
        code: 'T1E3',
        title: 'O Trem das Onze',
      },
      seasonEpisodes: [
        {
          episode: 'tt9000602',
          season: 1,
          number: 3,
          code: 'T1E3',
          title: 'O Trem das Onze',
          label: 'T1E3',
          current: false,
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const row = await bar(canvasElement)
    const boxes = (await row.findAllByRole('button')).map((b) =>
      b.getBoundingClientRect(),
    )
    await expect(boxes).toHaveLength(7)
    await expect(
      row.getByRole('button', { name: 'Qualidade: 1080p' }),
    ).toBeVisible()
    const { left, right } = canvasElement
      .querySelector('[data-player]')!
      .getBoundingClientRect()
    for (const box of boxes) {
      await expect(box.left).toBeGreaterThanOrEqual(left)
      await expect(box.right).toBeLessThanOrEqual(right)
    }
  },
}
