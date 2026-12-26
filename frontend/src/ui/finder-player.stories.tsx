import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { CUT_HINT_MS, cutIdle } from '@filmes/finder/cut-game'
import FinderPlayer from './finder-player'
import farolBackdrop from './fixture-posters/tt9000101-backdrop.svg?url'
import {
  FilmFacts,
  PlayingFacts,
  LoadingScreen,
  PauseScreen,
  PlayerPanel,
  DelayStepper,
  SyncControls,
  type PanelGroup,
} from './finder-player-panel'
import { PlayerMenu, type MenuRow } from './finder-player-menu'
import { Icon } from './ds/icons'
import { dark } from './ds/theme-decorators'
import { OverPicture, SkipButton } from './finder-skip'
import { NextEpisodeCard } from './next-episode-card'
import { profile, storyPlayer } from './player.fixture'

// The skin with no media behind it (top bar, middle and bottom row, as when a file fails to load), the loading screen at
// each step, then the side panels and the pause screen on their own.

const idle = () => undefined

const meta = {
  title: 'Finder/Web player',
  component: FinderPlayer,
  args: {
    film: 'story',
    player: storyPlayer,
    wait: { setCut: idle, show: idle, over: idle, leave: idle },
    source: { url: '/sem-video.mp4', next: 1, sources: [1, 2, 3] },
    profile,
    details: {
      title: 'Vila Serena',
      synopsis: 'Na cidade pequena, a chegada de uma família muda o verão.',
      episodeTitle: 'A volta',
    },
    episode: { episodeId: 'tt9000602', season: 1, episode: 2, code: 'T1E2' },
  },
} satisfies Meta<typeof FinderPlayer>
export default meta

export const Episode: StoryObj<typeof meta> = {}

export const Film: StoryObj<typeof meta> = {
  args: { episode: undefined, details: { title: 'Sal e Ferrugem' } },
}

/** ? lists the player's keys, over the picture, and ? or Esc closes it with the
 * focus back where it was. The keys still act, and a field keeps what is typed
 * in it (#3488). The real film is in `playback.e2e.ts`. */
export const Keys: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const list = () =>
      within(document.body).queryByRole('dialog', {
        name: 'Atalhos do teclado',
      })
    const { video, button } = await waitFor(() => ({
      video: canvasElement.querySelector('video')!,
      button: within(canvasElement).getByRole('button', { name: 'Opções' }),
    }))
    button.focus()
    await userEvent.keyboard('?')
    const open = await waitFor(() => {
      const dialog = list()
      if (!dialog) throw new Error('No list')
      return dialog
    })
    for (const [does, keys] of [
      ['Reproduzir ou pausar', 'espaço ou k'],
      ['Retroceder 10 segundos', '← ou j'],
      ['Ir para 0% a 90% do vídeo', '0 a 9'],
      ['Tela cheia', 'f'],
      ['Abrir ou fechar esta lista', '?'],
    ] as const)
      await expect(
        within(open).getByText(does).nextElementSibling,
      ).toHaveTextContent(keys)
    // No subtitle shows: its delay has nothing to move.
    await expect(within(open).queryByText(/^Legenda 0,5 s/)).toBeNull()

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(list()).toBeNull())
    await expect(button).toHaveFocus()

    await userEvent.keyboard('m')
    await expect(video).toHaveProperty('muted', true)
    await userEvent.keyboard('{Control>}m{/Control}')
    await expect(video).toHaveProperty('muted', true)
    await userEvent.keyboard('m')
    await expect(video).toHaveProperty('muted', false)

    const field = document.createElement('input')
    button.closest('[data-player]')!.append(field)
    await userEvent.type(field, 'm?k')
    await expect(field).toHaveValue('m?k')
    await expect(video).toHaveProperty('muted', false)
    await expect(list()).toBeNull()
    field.remove()
  },
}

/** Before a source: the server is still looking for one. */
export const Searching: StoryObj<typeof meta> = {
  args: { source: undefined },
}

const inFrame = (Story: () => React.ReactNode) => (
  <div className="@container relative aspect-video w-full overflow-hidden rounded-md">
    <Story />
  </div>
)

/** The source answered and its first seconds are arriving: the wide image,
 * the title, a thin bar and one short line (#3181). */
export const Loading: StoryObj<typeof meta> = {
  decorators: [inFrame, dark],
  render: () => (
    <LoadingScreen
      title="O Farol de Areia"
      backdrop={farolBackdrop}
      step="Carregando 42%"
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent(
      /^Preparando vídeo$/,
    )
    await expect(canvas.queryByText(/Acertar o corte/)).toBeNull()
  },
}

/** An episode with no wide image: the plain screen, and the game's hint. */
export const LoadingEpisode: StoryObj<typeof meta> = {
  decorators: [inFrame, dark],
  render: () => (
    <LoadingScreen
      title="T1E2 · O Trem das Onze"
      step="Procurando fonte"
      cut={cutIdle(-CUT_HINT_MS, 0)}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('button', {
        name: 'Toque para jogar',
      }),
    ).toBeVisible()
  },
}

const STEPS = [
  'Procurando fonte',
  'Procurando em 6 fontes em alemão ao mesmo tempo · 1 descartada',
  'Preparando vídeo',
]

function Steps() {
  const [at, setAt] = useState(0)
  return (
    <>
      <div className="relative aspect-video w-full overflow-hidden rounded-md @container">
        <LoadingScreen title="Vila Serena" step={STEPS[at % STEPS.length]!} />
      </div>
      <button type="button" className="min-h-11" onClick={() => setAt(at + 1)}>
        Próximo passo
      </button>
    </>
  )
}

/** Acertar o corte stays put while the step above it changes, wraps to a
 * second line, and the score takes the place of the prompt (#2892). */
export const LoadingSteps: StoryObj<typeof meta> = {
  decorators: [dark],
  render: () => <Steps />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByRole('progressbar')
    // The game takes its own room when it starts: the lines stay.
    const title = canvas.getByText('Vila Serena')
    const titleTop = title.getBoundingClientRect().top
    await userEvent.click(title)
    await expect(title.getBoundingClientRect().top).toBeCloseTo(titleTop, 0)
    await expect(canvas.queryByText(/Sequência/)).toBeNull()
    const ruler = canvasElement.querySelector('[data-cut-marker]')!
    const top = ruler.getBoundingClientRect().top
    for (const step of STEPS.slice(1)) {
      await userEvent.click(canvas.getByText('Próximo passo'))
      await expect(canvas.getByText(step, { exact: false })).toBeVisible()
      await expect(ruler.getBoundingClientRect().top).toBeCloseTo(top, 0)
    }
    await userEvent.click(title)
    await expect(canvas.getByText(/Sequência/)).toBeVisible()
    await expect(ruler.getBoundingClientRect().top).toBeCloseTo(top, 0)
  },
}

const choose = () => undefined

const [voice, subtitles]: [PanelGroup, PanelGroup] = [
  {
    label: 'Voz',
    value: 'pt',
    choices: [
      { value: 'pt', label: 'Português' },
      { value: 'en', label: 'Inglês' },
    ],
    empty: '',
    choose,
  },
  {
    label: 'Legenda',
    value: 'ass0',
    choices: [
      { value: 'off', label: 'Sem legendas' },
      { value: 'en', label: 'Inglês' },
      { value: 'ass0', label: 'Português', note: 'com estilo' },
    ],
    empty: '',
    choose,
  },
]

const [source, speed]: PanelGroup[] = [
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
  {
    label: 'Velocidade',
    value: '1',
    choices: [
      { value: '1', label: 'Normal' },
      { value: '1.5', label: '1,5×' },
    ],
    empty: '',
    choose,
  },
]

/** The side panel over a frame, as the player shows it. */
const frame = [
  dark,
  (Story: () => React.ReactNode) => (
    <div className="relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
      <Story />
    </div>
  ),
]

/** Voz (#2949): the file's tracks alone. */
export const VoicePanel: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => <PlayerPanel title="Voz" groups={[voice]} onClose={choose} />,
}

/** Two tracks in one language say what differs (#3185). */
export const VoiceOfOneLanguage: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Voz"
      groups={[
        {
          ...voice,
          value: 'de',
          choices: [
            { value: 'de', label: 'Alemão', note: '5.1' },
            { value: 'de2', label: 'Alemão', note: 'comentário · estéreo' },
            { value: 'en', label: 'Inglês' },
          ],
        },
      ]}
      onClose={choose}
    />
  ),
}

/** One language left: the row that plays, checked (#3185). */
export const VoiceAlone: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Voz"
      groups={[
        {
          ...voice,
          value: 'en',
          choices: [{ value: 'en', label: 'Inglês' }],
        },
      ]}
      onClose={choose}
    />
  ),
}

/** Legenda (#2949): the subtitles and their delay. */
export const SubtitlesPanel: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Legenda"
      groups={[subtitles]}
      onClose={choose}
      footer={<DelayStepper value="+0,3 s" onLess={idle} onMore={idle} />}
    />
  ),
}

/** A subtitle the server aligned (#2048): the sync above the delay. */
export const SyncedSubtitle: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Legenda"
      groups={[subtitles]}
      onClose={choose}
      footer={
        <>
          <SyncControls state="synced" onUndo={idle} onAgain={idle} />
          <DelayStepper value="+0,3 s" onLess={idle} onMore={idle} />
        </>
      }
    />
  ),
}

/** A subtitle synced by the audio in the browser (#2641). */
export const SpeechSyncedSubtitle: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Legenda"
      groups={[subtitles]}
      onClose={choose}
      footer={
        <>
          <SyncControls state="speech" onUndo={idle} onAgain={idle} />
          <DelayStepper value="0,0 s" onLess={idle} onMore={idle} />
        </>
      }
    />
  ),
}

/** The audio of another site that this page cannot read (#2641): the
 * delay is left to her. */
export const UnreadableAudio: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Legenda"
      groups={[subtitles]}
      onClose={choose}
      footer={
        <>
          <SyncControls state="unreadable" onUndo={idle} onAgain={idle} />
          <DelayStepper value="0,0 s" onLess={idle} onMore={idle} />
        </>
      }
    />
  ),
}

/** Opções (#2043): each row shows its value and opens its list; Janela
 * flutuante acts at once. */
const optionRows: MenuRow[] = [
  {
    label: 'Fonte',
    value: 'Fonte 1',
    icon: <Icon name="list" size={20} />,
    list: source,
  },
  { label: 'Velocidade', value: 'Normal', list: speed },
  {
    label: 'Qualidade',
    value: 'Melhor disponível',
    icon: <Icon name="film" size={20} />,
    list: speed,
  },
  {
    label: 'Imagem',
    value: 'Ajustar',
    icon: <Icon name="picture" size={20} />,
    list: speed,
  },
  {
    label: 'Aparência da legenda',
    value: 'Padrão',
    icon: <Icon name="textSize" size={20} />,
    list: speed,
  },
  {
    label: 'Janela flutuante',
    render: ({ className, children }) => (
      <button type="button" className={className}>
        {children}
      </button>
    ),
  },
]

export const Options: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerMenu
      title="Opções"
      kind="options"
      rows={optionRows}
      onClose={choose}
    />
  ),
}

/** The bar's Velocidade: the list alone, under its own heading. */
export const Speed: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel title="Velocidade" groups={[speed]} onClose={choose} />
  ),
}

export const Details: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Detalhes"
      groups={[]}
      onClose={choose}
      footer={
        <div className="flex flex-col gap-6">
          <PlayingFacts
            facts={[
              {
                label: 'Fonte',
                value: 'Fonte 2 · 4K · HEVC · DV · HDR10 · 88,6 GB',
                notes: [
                  'Torrentio + MediaFusion',
                  'Vila.Serena.S01E02.2160p.WEB-DL.DV.HEVC',
                ],
              },
              { label: 'Voz', value: 'Faixa 1 · Inglês · 5.1 · AC-3' },
              {
                label: 'Legenda',
                value: 'Português 1',
                notes: ['deste arquivo · OpenSubtitles', 'Atraso de +0,5 s'],
              },
            ]}
          />
          <FilmFacts
            title="Vila Serena"
            episode="T1E2 · A volta"
            facts={[2019, '45 min', 'Drama']}
            ageRating="14"
            ratings={[
              { text: 'Nota prevista: 4 de 5 estrelas', predicted: true },
              { text: 'IMDb 7,9' },
            ]}
            synopsis="Na cidade pequena, a chegada de uma família muda o verão."
            directors={[{ name: 'Ana Souza' }]}
            cast={[{ name: 'Bia Lima' }, { name: 'Caio Reis' }]}
          />
        </div>
      }
    />
  ),
}

/** A browser that cannot switch the file's audio: the source's own, the
 * other sources by language (#2049). */
export const PanelAudioBySource: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Voz"
      onClose={choose}
      groups={[
        {
          label: 'Voz',
          value: 'current',
          choices: [
            { value: 'current', label: 'Inglês' },
            { value: '2', label: 'Português' },
          ],
          empty: '',
          choose,
        },
      ]}
    />
  ),
}

/** A source with no subtitle. */
export const NoSubtitles: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PlayerPanel
      title="Legenda"
      onClose={choose}
      groups={[
        {
          label: 'Legenda',
          value: '',
          choices: [],
          empty: 'Nenhuma legenda disponível nesta fonte.',
          choose,
        },
      ]}
    />
  ),
}

export const Paused: StoryObj<typeof meta> = {
  decorators: frame,
  render: () => (
    <PauseScreen
      title="Vila Serena"
      episode="T1E2 · A volta"
      facts={[2019, '48 min']}
      ageRating="14"
      genres={['Drama', 'Mistério']}
      score={{ predicted: true, text: '7,9' }}
      synopsis="Na cidade pequena, a chegada de uma família muda o verão de todos: a casa do farol, fechada há vinte anos, acende de novo, e cada vizinho guarda uma razão para não querer saber por quê."
      evidence="dirigido por Helena Prado, como 3 filmes a que deu nota alta: A Cidade de Pedra (2010)"
      directors={[{ name: 'Helena Prado' }]}
      cast={[
        { name: 'Marta Lins' },
        { name: 'Caio Duarte' },
        { name: 'Júlia Sá' },
        { name: 'Rui Neves' },
      ]}
    />
  ),
}

/** Over the picture, while the episode's intro passes (IntroDB, #1946). */
export const SkipIntro: StoryObj<typeof meta> = {
  decorators: [
    dark,
    (Story: () => React.ReactNode) => (
      <div className="@container relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
        <Story />
      </div>
    ),
  ],
  render: () => <SkipButton label="Pular abertura" onSkip={choose} />,
}

export const SkipRecap: StoryObj<typeof meta> = {
  ...SkipIntro,
  render: () => <SkipButton label="Pular resumo" onSkip={choose} />,
}

const overEnd = (seconds: number) => (
  <div className="@container relative aspect-video w-full overflow-hidden rounded-md bg-sunken">
    <img src={farolBackdrop} alt="" className="size-full object-cover" />
    <OverPicture video={null} autoSkip={false} ended>
      <NextEpisodeCard
        code="T1E3"
        title="O verão que não acabou na cidade pequena"
        seconds={seconds}
        onPlay={choose}
        onCancel={choose}
        onClose={choose}
      />
    </OverPicture>
  </div>
)

/** The next episode counting down: on a phone, one line at the foot, with
 * the picture in sight (#3166). */
export const NextCountdown: StoryObj<typeof meta> = {
  decorators: [dark],
  render: () => overEnd(8),
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('status').parentElement!
    const picture = within(canvasElement).getByRole('presentation')
    await expect(card.clientHeight).toBeLessThan(picture.clientHeight / 2)
  },
}

/** With no countdown, the card can be closed. */
export const NextWaiting: StoryObj<typeof meta> = {
  decorators: [dark],
  render: () => overEnd(0),
}
