import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import {
  LEFT_HOUSEHOLD,
  POSITION_FAILURE,
} from '@filmes/finder/playback-recovery'
import { dark } from './ds/theme-decorators'
import { hold } from './player-device.fixture'
import { storyPlayer } from './player.fixture'
import './finder-player.css'
import { FailedPlayer } from './player-failure'

// What a play that ended without a film says in the player's own picture (#3777). On a 360 px phone the picture is about
// 200 px high: the message, the ways on and the × fit it whole, clear of each other.

type Args = Parameters<typeof FailedPlayer>[0] & { width?: number }

function Picture({ width = 360, ...props }: Args) {
  return (
    <div data-whole style={{ width, maxWidth: '100%' }}>
      <FailedPlayer {...props} />
    </div>
  )
}

const app = {
  kind: 'app' as const,
  label: 'Abrir no Finder',
  href: 'intent://play/tt1',
}
const vlc = {
  kind: 'vlc' as const,
  label: 'Abrir no VLC',
  href: 'intent://vlc',
}

const meta = {
  title: 'Finder/Failed player',
  component: Picture,
  decorators: [dark],
  beforeEach: hold('upright'),
  args: {
    player: storyPlayer,
    details: { title: 'O Farol de Areia' },
    household: 'casa-do-bruno',
    episode: 'T1E2',
    install: { stage: 'idle', begin: fn() },
    showOptions: fn(),
    close: fn(),
    failure: {
      mediaFailed: false,
      discoverAgain: true,
      blocked: 2,
      message:
        'Nenhuma das fontes encontradas abriu. Você pode buscar outras ou consultar “Onde assistir”.',
    },
  },
} satisfies Meta<typeof Picture>
export default meta
type Story = StoryObj<typeof meta>

const overlap = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** Everything in the picture shows with no scroll, and nothing covers
 * anything else. */
async function fits(canvas: HTMLElement) {
  const frame = canvas.querySelector('[data-player]')!
  const at = frame.getBoundingClientRect()
  const inside = within(canvas)
  const presses = [
    ...inside.getAllByRole('button'),
    ...inside.queryAllByRole('link'),
  ]
  const boxes = [inside.getByRole('alert'), ...presses].map((element) =>
    element.getBoundingClientRect(),
  )
  // The message leaves the corner of the × free.
  const words = document.createRange()
  words.selectNodeContents(inside.getByRole('alert'))
  boxes[0] = words.getBoundingClientRect()
  for (const box of boxes) {
    await expect(box.top).toBeGreaterThanOrEqual(at.top)
    await expect(box.bottom).toBeLessThanOrEqual(at.bottom)
    await expect(box.right).toBeLessThanOrEqual(at.right)
  }
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) await expect(overlap(a, b)).toBe(false)
  for (const box of boxes.slice(1))
    await expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
}

const named = (canvas: HTMLElement) =>
  [...canvas.querySelectorAll('button, a')].map(
    (way) => way.getAttribute('aria-label') ?? way.textContent,
  )

const offers = (...names: string[]): Story['play'] =>
  async function play({ canvasElement }) {
    await expect(named(canvasElement)).toEqual([...names, 'Fechar o player'])
    await fits(canvasElement)
  }

export const NewSources: Story = {
  play: async (context) => {
    await offers('Buscar novas fontes')!(context)
    const canvas = within(context.canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: 'Fechar o player' }),
    )
    await expect(context.args.close).toHaveBeenCalledOnce()
    // The search takes this picture's place, and the focus is still in it.
    await userEvent.click(
      canvas.getByRole('button', { name: 'Buscar novas fontes' }),
    )
    await expect(document.activeElement).toBe(
      context.canvasElement.querySelector('[data-whole]'),
    )
  },
}

/** The app and the retry; the list is right under the picture. */
export const AppFirst: Story = {
  args: {
    failure: {
      mediaFailed: true,
      links: [app, vlc],
      continueInApp: async (plain) => plain,
      resume: {
        position: 3_752_000,
        paused: false,
        audio: undefined,
        subtitles: null,
      },
      message:
        'As tentativas automáticas terminaram. Escolha uma fonte para continuar.',
    },
  },
  play: async (context) => {
    await offers('Continuar no app', 'Tentar novamente')!(context)
    // Over the whole screen, the arrow out of it and the way to the lists.
    const whole =
      context.canvasElement.querySelector<HTMLElement>('[data-whole]')!
    whole.dataset.expanded = 'true'
    await waitFor(() =>
      expect(named(context.canvasElement)).toEqual([
        'Voltar',
        'Continuar no app',
        'Tentar novamente',
        'Mais opções',
      ]),
    )
    await userEvent.click(
      within(context.canvasElement).getByRole('button', {
        name: 'Mais opções',
      }),
    )
    await expect(context.args.showOptions).toHaveBeenCalledOnce()
  },
}

/** The Episódio has not aired (#4920): the last one that did, first. */
export const NotAired: Story = {
  args: {
    advance: fn(),
    failure: {
      mediaFailed: false,
      actions: ['retry'],
      message: 'Este episódio ainda não estreou · Estreia em 27 nov',
      last: {
        episode: 'tt9050711',
        season: 1,
        number: 1,
        code: 'T1E1',
        title: 'Chegada',
        label: 'Assistir ao último que estreou · T1E1',
      },
    },
  },
  play: async (context) => {
    const last = 'Assistir ao último que estreou · T1E1'
    await offers(last, 'Tentar novamente')!(context)
    await userEvent.click(
      within(context.canvasElement).getByRole('button', { name: last }),
    )
    await expect(context.args.advance).toHaveBeenCalledWith('tt9050711')
  },
}

export const Settings: Story = {
  args: {
    failure: {
      mediaFailed: false,
      actions: ['settings', 'retry'],
      message:
        'Nenhuma fonte deste episódio combina com o áudio, a qualidade e a reprodução do perfil.',
    },
  },
  play: offers('Você › Reprodução', 'Tentar novamente'),
}

/** Before another language than hers plays (#3940). */
export const AnotherLanguage: Story = {
  args: {
    player: { ...storyPlayer, acceptLanguage: fn() },
    failure: {
      mediaFailed: false,
      actions: ['settings'],
      message:
        'Não achamos este episódio com áudio em português ou alemão. Quer assistir em outro idioma, só neste episódio?',
      languages: [
        { code: 'en', label: 'Inglês (original)' },
        { code: 'hi', label: 'Hindi' },
      ],
    },
  },
  play: async (context) => {
    await offers('Inglês (original)', 'Hindi', 'Você › Reprodução')!(context)
    await userEvent.click(
      within(context.canvasElement).getByRole('button', {
        name: 'Inglês (original)',
      }),
    )
    await expect(context.args.player.acceptLanguage).toHaveBeenCalledWith('en')
  },
}

export const LongestMessage: Story = {
  args: {
    failure: {
      mediaFailed: false,
      actions: ['retry'],
      message:
        'O Finder falhou neste aparelho antes da resposta. Tente novamente; se continuar, atualize o app ou a página.',
    },
  },
  play: offers('Tentar novamente'),
}

/** Another try would fail the same: only the way out. */
export const NothingToTry: Story = {
  args: { failure: { mediaFailed: false, ...LEFT_HOUSEHOLD.account } },
  play: offers(),
}

export const WhereSheStopped: Story = {
  args: {
    failure: {
      mediaFailed: false,
      position: true,
      message: POSITION_FAILURE.message,
    },
  },
  play: offers('Tentar de novo', 'Começar do início'),
}

/** A title that only the Motor plays here (#4919): it leads. */
export const OnlyTheMotor: Story = {
  beforeEach: hold('computer'),
  args: {
    width: 640,
    failure: {
      mediaFailed: false,
      code: 'torrent_only',
      links: [{ ...app, label: 'Abrir no app' }],
      installers: [{ label: 'Baixar para Windows', href: '#windows' }],
      message:
        'Este título não abre direto neste navegador agora. Com o Motor do filmes neste computador, ele toca aqui.',
    },
  },
  play: async (context) => {
    await offers(
      'Instalar o Motor do filmes',
      'Abrir no app',
      'Tentar novamente',
    )!(context)
    await userEvent.click(
      within(context.canvasElement).getByRole('link', {
        name: 'Instalar o Motor do filmes',
      }),
    )
    await expect(context.args.install.begin).toHaveBeenCalledOnce()
  },
}

/** On a computer the lists are right under it: no button leads to them. */
export const Computer: Story = {
  beforeEach: hold('computer'),
  args: { ...AppFirst.args, width: 900 },
  play: offers('Continuar no app', 'Tentar novamente'),
}
