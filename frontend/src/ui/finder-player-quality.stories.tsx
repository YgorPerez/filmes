import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import {
  pickTold,
  type PickStage,
  type PlayerPick,
} from '@filmes/finder/player-pick'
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
const player = {
  ...storyPlayer,
  chooseQuality: chose,
  // 1080p plays, and nothing at 480p opened.
  copies: { spent: ['5'], preparing: ['3'], shown: [1080] },
}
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
      '4Ksó em inglês · a confirmar22,5 GB',
      '1080pjá tocou8,2 GB',
      '720ppreparando1,4 GB',
    ])
    await expect(list.getByRole('radio', { name: /Automática/ })).toHaveFocus()
    await userEvent.click(list.getByRole('radio', { name: /720p/ }))
    await expect(chose).toHaveBeenLastCalledWith(720, undefined)
    // The language is told, so the play may leave hers.
    await userEvent.click(list.getByRole('radio', { name: /4K/ }))
    await expect(chose).toHaveBeenLastCalledWith(2160, 'en')
    await userEvent.keyboard('{Escape}')
    await expect(button).toHaveFocus()
  },
}

/** Nothing of the quality she picked opened: its line goes, and the focus with
 * the choice in use, as the keys would leave the panel otherwise (#4672). */
export const Exhausted: Story = {
  render: function Exhausts(args) {
    const [spent, setSpent] = useState<string[]>([])
    return (
      <Player
        {...args}
        player={{
          ...player,
          copies: { ...player.copies, spent },
          chooseQuality: async () => setSpent(['3', '5']),
        }}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const { list } = await open(canvasElement, '1080p')
    await userEvent.click(list.getByRole('radio', { name: /720p/ }))
    await expect(lines(list.getAllByRole('radio'))).toEqual([
      'Automáticaagora em 1080p',
      '4Ksó em inglês · a confirmar22,5 GB',
      '1080pjá tocou8,2 GB',
    ])
    await expect(list.getByRole('radio', { name: /Automática/ })).toHaveFocus()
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

const at720 = { ...source, next: 3 }
const to1080: PlayerPick = {
  kind: 'quality',
  asked: { quality: 1080 },
  playing: { quality: 720 },
}
const toGerman: PlayerPick = {
  kind: 'voice',
  asked: { language: 'de' },
  playing: { language: 'pt-BR' },
}
const told = (pick: PlayerPick, stage: PickStage) => ({
  kind: pick.kind,
  told: pickTold(pick, stage),
})

/** The notice over the film, which a screen reader hears from one place. */
async function notice(canvas: HTMLElement, text: string) {
  const said = await within(canvas).findAllByText(text)
  await expect(said).toHaveLength(1)
  await expect(said[0]!.closest('[role=status]')).not.toBeNull()
}

/** She picked 1080p over 720p (#3914): the button says it at once with the
 * loading mark, the notice says what is coming, and the film goes on. */
export const Changing: Story = {
  args: {
    player: {
      ...player,
      pending: true,
      pickedQuality: 1080,
      pick: told(to1080, 'asked'),
    },
    source: at720,
  },
  play: async ({ canvasElement }) => {
    const row = await bar(canvasElement)
    const button = await row.findByRole('button', {
      name: 'Qualidade: 1080p, mudando',
    })
    await expect(button.querySelector('[data-changing]')).toBeVisible()
    await notice(canvasElement, 'Mudando para 1080p…')
    // Another pick may take its place, and a tap on what plays cancels it.
    await userEvent.click(button)
    const list = within(
      await within(document.body).findByRole('dialog', { name: 'Qualidade' }),
    )
    await expect(list.getByRole('radio', { name: /1080p/ })).toBeChecked()
    await userEvent.click(list.getByRole('radio', { name: /720p/ }))
    await expect(chose).toHaveBeenLastCalledWith(720, undefined)
    await userEvent.keyboard('{Escape}')
  },
}

/** A pick that nothing answers, once the story says so. */
function Unanswered(props: ComponentProps<typeof Player>) {
  const [stage, setStage] = useState<'asked' | 'failed'>('asked')
  const changing = stage === 'asked'
  return (
    <>
      <Player
        {...props}
        player={{ ...player, pending: changing, pick: told(to1080, stage) }}
      />
      <button type="button" onClick={() => setStage('failed')}>
        Nada abre
      </button>
    </>
  )
}

/** Nothing at 1080p opened: the button goes back to what plays. */
export const NotOpened: Story = {
  args: { source: at720 },
  render: (args) => <Unanswered {...args} />,
  play: async ({ canvasElement }) => {
    const row = await bar(canvasElement)
    await notice(canvasElement, 'Mudando para 1080p…')
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Nada abre' }),
    )
    await notice(canvasElement, '1080p não abriu. Continua em 720p.')
    const button = row.getByRole('button', { name: 'Qualidade: 720p' })
    await expect(button.querySelector('[data-changing]')).toBeNull()
  },
}

/** A voice that is in another file: the mark is on Voz. */
export const ChangingVoice: Story = {
  args: {
    player: {
      ...player,
      pending: true,
      pick: told(toGerman, 'asked'),
    },
    source: at720,
  },
  play: async ({ canvasElement }) => {
    const row = await bar(canvasElement)
    const voice = await row.findByRole('button', {
      name: 'Voz: Alemão, mudando',
    })
    await expect(voice.querySelector('[data-changing]')).toBeVisible()
    await expect(
      row.getByRole('button', { name: 'Qualidade: 720p' }),
    ).toBeVisible()
    await notice(canvasElement, 'Mudando para alemão…')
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
