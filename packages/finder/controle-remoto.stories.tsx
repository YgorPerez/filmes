import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import backdrop from '../../frontend/src/ui/fixture-posters/tt9000101-backdrop.svg?url'
import {
  liveController,
  TV_ACCEPTS,
  type Playback,
  type TvScreen,
} from './live'
import { remoteKeys, type RemoteTitle } from './remote-control'
import type { PanelAsk, PanelFrame } from './remote-panels'
import { RemoteView } from './remote-view'
import { tvPanels } from './story-panels'
import { find, press as presses, settles, type Play } from './story-press'
import { framed, framedLargeText, framedLight, phone } from './story-rooms'
import { TvPicker } from './tv-picker'
import { BarRoom, useViewport, ViewportRoot } from './viewport-root'
import type { WholeTvState } from './whole-tv'
import { WholeTvPart, WholeTvSetup } from './whole-tv-view'

// The TV's remote on the phone (#3036): the keys on every screen of the
// TV, the text of its field and why its volume does not move; and, while it
// plays, the player's controls over the title's picture (#3764).

export default {
  title: 'Screens/Controle remoto',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const keys = { down: press, up: press, press, release: press }
const volume = { fixed: false, level: 6, max: 15, muted: false }
const app: TvScreen = { type: 'screen', at: 'app', volume }
const player: TvScreen = { type: 'screen', at: 'player', volume }
const playing: Playback = {
  type: 'state',
  film: 'tt9000102',
  generation: 1,
  nonce: 'a',
  playing: true,
  position: 1_520_000,
  duration: 6_300_000,
  audio: [1, 2],
  audioNames: ['Inglês', 'Português'],
  selectedAudio: 1,
  subtitles: [1, 2],
  subtitleNames: ['Português', 'Inglês'],
  selectedSubtitles: 1,
  sources: [1, 2],
  sourceNames: ['1080p · 4,1 GB', '720p · 1,8 GB'],
  source: 1,
}

const film: RemoteTitle = { title: 'O Farol de Areia', picture: backdrop }
const episode: Playback = {
  ...playing,
  film: 'tt9050701',
  episodeId: 'tt9050712',
  season: 1,
  episode: 2,
  hasNext: true,
}
const show: RemoteTitle = {
  title: 'Estação Norte',
  picture: backdrop,
  episodes: [{ episode: 'tt9050712', title: 'Plataforma 2' }],
}

type Props = Partial<ComponentProps<typeof RemoteView>>

function Page(props: Props) {
  const { height } = useViewport()
  return (
    <View style={{ height }}>
      <RemoteView
        tv="TV da sala"
        screen={app}
        playback={liveController(press)}
        ask={press}
        keys={keys}
        volume={press}
        write={press}
        submit={press}
        choose={press}
        back={press}
        leave={press}
        openTitle={press}
        watchHere={press}
        picker={
          <TvPicker control={press} claim={press} guide={press} tvs={[]} />
        }
        {...props}
      />
    </View>
  )
}

/** A phone lying down, whatever the size of the browser's window. */
const Sideways = (props: Props) => (
  <View style={{ width: 844, height: 390 }}>
    <ViewportRoot>
      <Page {...props} />
    </ViewportRoot>
  </View>
)

export const Keys = { ...phone, render: () => <Page /> }

export const Light = {
  ...phone,
  decorators: [framedLight],
  render: () => <Page />,
}

export const TextField = {
  ...phone,
  render: () => (
    <Page
      screen={{
        ...app,
        field: { secret: false, numeric: false, label: 'Buscar' },
      }}
    />
  ),
}

export const Pin = {
  ...phone,
  render: () => (
    <Page
      screen={{
        ...app,
        field: { secret: true, numeric: true, label: 'PIN de Ana' },
      }}
    />
  ),
}

/** What the phone sent to the TV, in the plays below. */
const sent: object[] = []

/** A TV that plays `frame`, says it again after each command, and is on a
 * PIN while `asks`. */
function Live({
  frame,
  direct,
  ...props
}: Props & { frame: Playback; direct?: boolean }) {
  const [remote] = useState(() => {
    const controller = liveController((message) => {
      sent.push(message)
      controller.receive(frame)
    })
    controller.receive(frame)
    return controller
  })
  const [held] = useState(() =>
    remoteKeys(
      (message) => void sent.push(message),
      () => press,
    ),
  )
  const [panel, setPanel] = useState<PanelFrame>()
  const [answers] = useState(() => tvPanels(setPanel, direct))
  function ask(message: PanelAsk) {
    sent.push(message)
    answers(message)
  }
  const [asks, setAsks] = useState(false)
  const field = { secret: true, numeric: true, label: 'PIN de Ana' }
  return (
    <>
      <Page
        screen={asks ? { ...player, field } : player}
        frame={frame}
        playback={remote}
        panel={panel}
        ask={ask}
        keys={held}
        title={film}
        openTitle={(page) => sent.push(page)}
        watchHere={(title) => sent.push(title)}
        volume={(change) => sent.push({ type: 'volume', do: change })}
        {...props}
      />
      {/* Out of the page's height, and of its pictures. */}
      <div style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }}>
        <button type="button" onClick={() => setAsks(!asks)}>
          Campo na TV
        </button>
        <button type="button" onClick={() => held.down('up')}>
          Segurar uma seta
        </button>
      </div>
    </>
  )
}

const said = () => sent.splice(0)
const same = (one: unknown, other: unknown) => {
  const [a, b] = [JSON.stringify(one), JSON.stringify(other)]
  if (a !== b) throw new Error(`${a} is not ${b}`)
}
const shows = (words: string) =>
  [...document.querySelectorAll('[role=button]')].some(
    (node) => (node.getAttribute('aria-label') ?? node.textContent) === words,
  )
const onFace = (face: 'player' | 'keys') =>
  settles(() => {
    if (shows('Pausar') !== (face === 'player')) throw new Error('Not ' + face)
    if (shows('Para cima') !== (face === 'keys')) throw new Error('Not ' + face)
  })

/** On the player's face as it opens, each button does what its icon says. */
export const Playing = {
  ...phone,
  render: () => <Live frame={playing} />,
  play: async ({ userEvent }: Play) => {
    said()
    await onFace('player')
    const tap = presses(userEvent)
    await tap('Pausar')
    await tap('Avançar 10 s')
    await tap('Tirar o som da TV')
    same(said(), [
      { type: 'pause', nonce: 'a' },
      { type: 'seek', nonce: 'a', position: 1_530_000 },
      { type: 'volume', do: 'mute' },
    ])
  },
}

/** A drag seeks once, as she lets go, and never from beside the mark. */
export const Dragging = {
  ...phone,
  render: () => <Live frame={playing} />,
  play: async () => {
    await onFace('player')
    said()
    const bar = await find('[aria-label="Posição"]', 'Posição')
    const { left, top, width, height } = bar.getBoundingClientRect()
    const mark = left + (playing.position / playing.duration) * width
    const mouse = (type: string, x: number) =>
      bar.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          button: 0,
          buttons: type === 'mouseup' ? 0 : 1,
          clientX: x,
          clientY: top + height / 2,
        }),
      )
    mouse('mousedown', mark)
    mouse('mousemove', mark + 40)
    mouse('mousemove', mark + 2)
    mouse('mouseup', mark + 2)
    same(said(), [])
    mouse('mousedown', mark)
    mouse('mousemove', mark + 60)
    mouse('mousemove', left + width / 2)
    await settles(() => {
      const words = document.body.textContent
      if (!words.includes('52:30')) throw new Error('No time')
      if (words.includes('(+')) throw new Error('A difference')
      const dot = document.querySelector('[data-testid=seek-mark]')
      if (!dot) throw new Error('No mark')
      const box = dot.getBoundingClientRect()
      same([box.width, box.height], [6, 6])
    })
    same(said(), [])
    mouse('mouseup', left + width / 2)
    same(said(), [{ type: 'seek', nonce: 'a', position: 3_150_000 }])
    // Left on the screen for the picture: another drag, from where the thumb
    // waits for the TV.
    mouse('mousedown', left + width / 2)
    mouse('mousemove', left + (width * 3) / 4)
  },
}

const bar = () => find('[aria-label="Posição"]', 'Posição')
const reads = (words: string) =>
  settles(() => {
    if (!document.body.textContent.includes(words))
      throw new Error('No ' + words)
  })

/** The thumb stays where she let go: the TV here says the old place once
 * more, and never the new one. */
export const LetGo = {
  ...phone,
  render: () => <Live frame={playing} />,
  play: async () => {
    await onFace('player')
    const { left, top, width, height } = (await bar()).getBoundingClientRect()
    const mouse = async (type: string, x: number) =>
      (await bar()).dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          button: 0,
          buttons: type === 'mouseup' ? 0 : 1,
          clientX: x,
          clientY: top + height / 2,
        }),
      )
    await mouse('mousedown', left + width / 4)
    await mouse('mousemove', left + width / 2)
    await mouse('mouseup', left + width / 2)
    await reads('−52:30')
    await new Promise((later) => setTimeout(later, 500))
    await reads('−52:30')
  },
}

const LOADING = {
  type: 'idle',
  loading: {
    film: episode.film,
    episodeId: 'tt9050712',
    season: 1,
    episode: 2,
    choices: ['Assistir em outro idioma', 'Cancelar'],
  },
} as const

/** What the receiver knows of each quality it offers (#4672). */
export const Qualities = {
  ...phone,
  render: () => (
    <Live
      frame={{
        ...playing,
        qualities: [2160, 1080, 720],
        qualityProofs: ['announced', 'played', 'preparing'],
        quality: 1080,
      }}
    />
  ),
  play: async ({ userEvent }: Play) => {
    await onFace('player')
    await presses(userEvent)('Qualidade')
    await settles(() => {
      for (const words of ['a confirmar', 'já tocou', 'preparando'])
        if (!document.body.textContent.includes(words))
          throw new Error(words + ' is missing')
    })
  },
}

/** The TV looks for the title, or changes its source: the picture and the
 * name stay, with nothing to control yet. */
export const Loading = {
  ...phone,
  render: () => (
    <Page
      screen={player}
      frame={LOADING}
      title={show}
      choose={(words) => sent.push({ words })}
    />
  ),
  play: async ({ userEvent }: Play) => {
    await reads('Carregando na TV da sala…')
    if (shows('Para cima')) throw new Error('The arrows')
    // What the TV's own loading screen offers (#3999).
    said()
    await presses(userEvent)('Assistir em outro idioma')
    await presses(userEvent)('Cancelar')
    same(
      said(),
      LOADING.loading.choices.map((words) => ({ words })),
    )
    await presses(userEvent)('Controle completo')
    await find('[role=button]', 'Para cima')
    await reads('Carregando na TV da sala…')
    await presses(userEvent)('Voltar ao player')
    await reads('T1E2 · Plataforma 2')
  },
}

export const LoadingSideways = {
  ...phone,
  render: () => <Sideways screen={player} frame={LOADING} title={show} />,
  play: () => reads('Carregando na TV da sala…'),
}

/** The film waits for its only file (#6050): she pauses it and jumps in it,
 * and still chooses another file or leaves. */
const WAITS = {
  type: 'idle' as const,
  loading: {
    film: playing.film,
    choices: ['Escolher fonte', 'Cancelar'],
    held: {
      type: 'state' as const,
      film: playing.film,
      generation: 1,
      nonce: 'a',
      playing: true,
      buffering: true,
      position: playing.position,
      duration: playing.duration,
      source: 1,
    },
  },
}

export const WaitsForItsFile = {
  ...phone,
  render: () => (
    <Page
      screen={player}
      frame={WAITS}
      title={film}
      choose={(words) => sent.push({ words })}
    />
  ),
  play: async ({ userEvent }: Play) => {
    await find('[role=button]', 'Pausar')
    said()
    await presses(userEvent)('Escolher fonte')
    await presses(userEvent)('Cancelar')
    same(
      said(),
      WAITS.loading.choices.map((words) => ({ words })),
    )
    await presses(userEvent)('Controle completo')
    await find('[role=button]', 'Escolher fonte')
    await presses(userEvent)('Voltar ao player')
    await reads('Carregando na TV da sala…')
  },
}

/** Every control fits on a phone lying down. */
export const WaitsForItsFileSideways = {
  render: () => <Sideways screen={player} frame={WAITS} title={film} />,
  play: async () => {
    await find('[role=button]', 'Pausar')
    await find('[role=button]', 'Escolher fonte')
    await find('[role=button]', 'Cancelar')
  },
}

/** An older TV says only which title it loads. */
export const LoadingOlder = {
  ...phone,
  render: () => (
    <Page
      screen={player}
      frame={{ type: 'idle', loading: { film: episode.film } }}
      title={show}
    />
  ),
  play: async () => {
    await reads('Carregando na TV da sala…')
    if (shows('Cancelar')) throw new Error('A button of nothing')
  },
}

/** The picture stopped for its file: it still plays, and can be paused. */
export const Buffering = {
  ...phone,
  render: () => <Live frame={{ ...episode, buffering: true }} title={show} />,
  play: async () => {
    await onFace('player')
    await reads('Carregando na TV da sala…')
  },
}

/** The one button changes the face, the TV's field takes the keys for as
 * long as it is there, and a key held through a change is let go. */
export const Faces = {
  ...phone,
  render: () => <Live frame={playing} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    const click = async (name: string) =>
      (await find('button', name)).dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
    const field = () => click('Campo na TV')
    await onFace('player')
    await field()
    await onFace('keys')
    await find('input', 'PIN de Ana, na TV')
    await field()
    await onFace('player')
    await tap('Controle completo')
    await onFace('keys')
    said()
    await click('Segurar uma seta')
    await tap('Voltar ao player')
    await onFace('player')
    same(said(), [
      { type: 'key', key: 'up', action: 'down' },
      { type: 'key', key: 'up', action: 'up' },
    ])
    await tap('Controle completo')
    await onFace('keys')
  },
}

/** A TV that opens its panels here (#3765, #3766). */
const withPanels = { frame: playing, accepts: TV_ACCEPTS }
const series = { frame: episode, title: show, accepts: TV_ACCEPTS }
const intro = { label: 'Pular abertura', to: 1_600_000 }
const skipping = { ...series, frame: { ...episode, skip: intro } }
const has = (words: string) => {
  if (!document.body.textContent.includes(words)) throw new Error('No ' + words)
}

/** Voz is the player's own, and the check follows the row she took. */
export const Voice = {
  ...phone,
  render: () => <Live {...withPanels} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    said()
    await tap('Voz')
    await tap('Português, estéreo')
    same(said(), [
      { type: 'panel', name: 'voice', do: 'open' },
      { type: 'panel', name: 'voice', do: 'take', sample: 1, row: 1 },
    ])
    await settles(() => {
      const row = document.querySelector('[aria-label="Português, estéreo"]')
      if (row?.getAttribute('aria-selected') !== 'true')
        throw new Error('Not marked')
    })
  },
}

/** Sixty subtitles: a line for each language, the versions behind its arrow,
 * and a page goes back to the one under it. */
export const Subtitles = {
  ...phone,
  render: () => <Live {...withPanels} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Legenda')
    await tap('Versões: Português')
    await find('[role=button]', 'Português 20')
    await tap('Voltar a Legenda')
    await tap('Inglês')
    await tap('Versões: Inglês')
    await find('[role=button]', 'Inglês 20')
    await tap('Voltar a Legenda')
    await find('[role=button]', 'Desligada')
  },
}

export const SubtitleTime = {
  ...phone,
  render: () => <Live {...withPanels} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Legenda')
    await tap('Legenda fora de tempo?, abre outra página')
    await tap('Atrasar a legenda 0,1 segundo')
    await tap('Atrasar a legenda 0,1 segundo')
    await settles(() => has('+0,2 s'))
  },
}

export const SubtitleLook = {
  ...phone,
  decorators: [framedLight],
  render: () => <Live {...withPanels} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Legenda')
    await tap('Aparência, abre outra página')
    await tap('Amarelo clássico')
    // Drawn, and so measured.
    await settles(() => has('Altura da legenda · 8%'))
    const track = await find(
      '[aria-label="Altura da legenda"]',
      'Altura da legenda',
    )
    const { left, top, width, height } = track.getBoundingClientRect()
    said()
    const mouse = (type: string, x: number) =>
      track.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          button: 0,
          buttons: type === 'mouseup' ? 0 : 1,
          clientX: x,
          clientY: top + height / 2,
        }),
      )
    mouse('mousedown', left + 10)
    mouse('mousemove', left + width - 1)
    same(said(), [])
    mouse('mouseup', left + width + 20)
    const [take] = said() as { value?: number }[]
    same(take?.value, 80)
    await settles(() => has('80%'))
  },
}

export const Quality = {
  ...phone,
  render: () => <Live {...withPanels} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Qualidade')
    await find('[role=button]', '720p, 1,8 GB · só em inglês')
    await tap('Ver todas as fontes (4), abre outra página')
    await find('[role=button]', '1080p, 4,1 GB')
  },
}

/** The Temporada, then the episode in it: the TV plays it. */
export const Episodes = {
  ...phone,
  render: () => <Live {...series} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    said()
    await tap('Episódios')
    await settles(() => {
      const row = document.querySelector('[aria-label="T1E2 · Plataforma 2"]')
      if (row?.getAttribute('aria-selected') !== 'true')
        throw new Error('Not marked')
    })
    await tap('Próxima temporada')
    await tap('T2E1 · Plataforma 1')
    same(said(), [
      { type: 'panel', name: 'episodes', do: 'open' },
      { type: 'panel', name: 'episodes', do: 'take', sample: 1, row: 0, by: 1 },
      { type: 'panel', name: 'episodes', do: 'take', sample: 1, row: 1 },
    ])
  },
}

/** Detalhes as the player has it, and the title's page on this phone. */
export const Details = {
  ...phone,
  render: () => <Live {...series} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Detalhes')
    await settles(() => has('Nota prevista: 4,5 de 5 estrelas · IMDb 7,8'))
    await find('[aria-label="Classificação: 14"]', 'Classificação: 14')
    said()
    await tap('Ver mais detalhes')
    same(said(), [{ id: 'tt9050701', show: true, code: 'T1E2' }])
  },
}

export const TechnicalDetails = {
  ...phone,
  decorators: [framedLight],
  render: () => <Live {...series} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Detalhes')
    await tap('Dados técnicos, abre outra página')
    await settles(() => has('no lugar de uma fonte que não abriu'))
    if (shows('Ver mais detalhes')) throw new Error('On the page under it')
  },
}

export const Options = {
  ...phone,
  render: () => <Live {...withPanels} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    if (shows('Episódios')) throw new Error('A film has none')
    await tap('Opções')
    await tap('Velocidade, abre outra página')
    await tap('1,5×')
    await tap('Voltar a Opções')
    await settles(() => has('1,5×'))
  },
}

/** Ver aqui (#3767): she watches there, so it goes on in her place at once. */
export const WatchHere = {
  ...phone,
  render: () => <Live {...withPanels} frame={{ ...playing, mine: true }} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Opções')
    said()
    await tap('Ver aqui')
    same(said(), [{ film: playing.film, position: playing.position }])
  },
}

/** Others watch there: it asks before it writes in her profile. */
export const WatchHereAsks = {
  ...phone,
  render: () => <Live {...series} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Opções')
    said()
    await tap('Ver aqui')
    await settles(() => has('Outro perfil está assistindo na TV.'))
    same(said(), [])
  },
}

/** One from before it offers nothing. */
export const WatchHereOlderTv = {
  ...phone,
  render: () => (
    <Live
      {...withPanels}
      accepts={TV_ACCEPTS.filter((name) => name !== 'here')}
    />
  ),
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Opções')
    await settles(() => has('Velocidade'))
    if (shows('Ver aqui')) throw new Error('Offered on an older TV')
  },
}

export const FilmVolume = {
  ...phone,
  render: () => <Live {...withPanels} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Opções')
    await tap('Volume do filme, abre outra página')
    await tap('Mudo')
    await settles(() => has('Volume do filme · 0%'))
    await tap('Voltar a 100%')
    await settles(() => has('Volume do filme · 100%'))
  },
}

export const FilmVolumeDirect = {
  ...phone,
  render: () => <Live {...withPanels} direct />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Opções')
    await tap('Volume do filme, abre outra página')
    await settles(() => has('O som vai direto para a soundbar'))
  },
}

export const Report = {
  ...phone,
  render: () => <Live {...series} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    await tap('Opções')
    await tap('Relatar problema, abre outra página')
    await find('[role=button]', 'Enviar')
  },
}

export const ReportSent = {
  ...phone,
  render: () => <Live {...series} />,
  play: async ({ userEvent }: Play) => {
    await Report.play({ userEvent })
    await presses(userEvent)('Enviar')
    await settles(() => has('Problema enviado. Obrigado!'))
  },
}

/** The mark the TV's player offers, over the picture. */
export const SkipIntro = {
  ...phone,
  render: () => <Live {...skipping} />,
  play: async ({ userEvent }: Play) => {
    await onFace('player')
    said()
    await presses(userEvent)('Pular abertura')
    same(said(), [{ type: 'seek', nonce: 'a', position: 1_600_000 }])
  },
}

export const SubtitlesLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Live {...withPanels} />,
  play: async ({ userEvent }: Play) => {
    await presses(userEvent)('Legenda')
    await find('[role=button]', 'Desligada')
  },
}

/** What the TV says of a pick (#3911), in the place of where it plays. */
export const PickUnderWay = {
  ...phone,
  render: () => (
    <Live {...withPanels} frame={{ ...playing, pick: 'Mudando para 1080p…' }} />
  ),
  play: async () => {
    await onFace('player')
    if (document.body.textContent?.includes('Tocando na TV'))
      throw new Error('Where it plays is still said')
  },
}

/** The TV has not answered yet. */
export const PanelWaiting = {
  ...phone,
  render: () => <Live {...withPanels} panel={undefined} />,
  play: async ({ userEvent }: Play) => {
    await presses(userEvent)('Legenda')
    await find('[aria-label="Esperando a TV"]', 'Esperando a TV')
  },
}

/** An older TV: Voz, Legenda and Fonte open from a button, with the names it
 * says and the line to update it. */
export const Lists = {
  ...phone,
  render: () => <Live frame={episode} title={show} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    said()
    if (shows('Português')) throw new Error('The list is in the page')
    await tap('Voz')
    await settles(() => has('Atualize o Finder na TV'))
    await tap('Português')
    same(said(), [{ type: 'audio', nonce: 'a', value: 2 }])
    await settles(() => {
      if (shows('Português')) throw new Error('Still open')
    })
    await tap('Legenda')
    await find('[role=button]', 'Desligada')
  },
}

export const Episode = {
  ...phone,
  render: () => <Live frame={episode} title={show} />,
}

/** Nothing read of the title: a plain ground, and every control. */
export const NoPicture = {
  ...phone,
  decorators: [framedLight],
  render: () => <Live frame={playing} title={undefined} />,
}

export const PlayingLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Live {...skipping} />,
}

export const PlayingSideways = {
  ...phone,
  render: () => (
    <Sideways screen={player} {...skipping} playback={liveController(press)} />
  ),
  play: async () => {
    await onFace('player')
    const inside = document.querySelector('[data-testid=remote-picture]')
    if (!inside) throw new Error('No picture')
    for (const name of ['Pausar', 'Opções', 'Pular abertura']) {
      const box = (await find('[role=button]', name)).getBoundingClientRect()
      if (box.bottom > 390) throw new Error(name + ' is under the fold')
    }
  },
}

export const KeysSideways = {
  ...phone,
  render: () => <Sideways screen={player} frame={episode} title={show} />,
  play: async ({ userEvent }: Play) => {
    // Drawn upright until its size is measured, with the button at the foot.
    await settles(() => {
      const button = [...document.querySelectorAll('[role=button]')].find(
        (node) => node.textContent === 'Controle completo',
      )
      if (!button || button.getBoundingClientRect().top > 60)
        throw new Error('Still upright')
    })
    await presses(userEvent)('Controle completo')
    await onFace('keys')
  },
}

const BARS = { top: 24, bottom: 24, left: 0, right: 0 }

/** The lowest phone lying down, with the system's bars: every key is whole
 * over the gesture bar. */
export const KeysSidewaysLow = {
  ...phone,
  render: () => (
    <View style={{ width: 740, height: 360 }}>
      <ViewportRoot insets={BARS}>
        <BarRoom className="bg-canvas">
          <Page screen={app} />
        </BarRoom>
      </ViewportRoot>
    </View>
  ),
  play: () =>
    settles(() => {
      const names = ['OK', 'Voltar, na TV', 'Início, na TV', 'Vol +']
      const keys = [...document.querySelectorAll('[role=button]')].filter(
        (node) =>
          names.includes(node.getAttribute('aria-label') ?? '') ||
          node.textContent === 'Vol +',
      )
      if (keys.length < names.length) throw new Error('Not every key')
      for (const key of keys) {
        const { bottom, height } = key.getBoundingClientRect()
        const said = `${key.textContent}: ${height} high, down to ${bottom}`
        if (bottom > 360 - BARS.bottom || height < 48) throw new Error(said)
      }
    }),
}

export const NextEpisode = {
  ...phone,
  render: () => (
    <Live
      frame={{ ...episode, playing: false, countdown: true }}
      title={show}
    />
  ),
  play: async ({ userEvent }: Play) => {
    said()
    const tap = presses(userEvent)
    await tap('Cancelar contagem')
    await tap('Próximo episódio')
    same(said(), [
      { type: 'cancel', nonce: 'a' },
      { type: 'next', nonce: 'a' },
    ])
  },
}

export const FixedVolume = {
  ...phone,
  render: () => (
    <Page screen={{ ...app, volume: { ...volume, fixed: true } }} />
  ),
}

export const NotConnected = {
  ...phone,
  render: () => (
    <Page
      tv={undefined}
      screen={undefined}
      picker={
        <TvPicker
          control={press}
          claim={press}
          guide={press}
          tvs={[{ id: 'a1', name: 'TV da sala' }]}
        />
      }
    />
  ),
}

/** With Finder closed on the TV (#3145). */
function Outside({ state, on }: Pick<WholeTvState, 'state' | 'on'>) {
  return (
    <Page
      screen={undefined}
      outside={{}}
      whole={
        <WholeTvPart
          whole={{ state, on }}
          known
          inFinder={false}
          setUp={press}
          turnOff={press}
          remove={press}
        />
      }
    />
  )
}

export const WholeTv = {
  ...phone,
  render: () => <Outside state="ready" on />,
}

export const WholeTvAway = {
  ...phone,
  render: () => <Outside state="away" />,
}

export const WholeTvUnpaired = {
  ...phone,
  decorators: [framedLight],
  render: () => <Outside state="unpaired" />,
}

export const WholeTvOffered = {
  ...phone,
  render: () => (
    <Page
      whole={
        <WholeTvPart
          whole={{}}
          known={false}
          inFinder
          setUp={press}
          turnOff={press}
          remove={press}
        />
      }
    />
  ),
}

function Setup(setup: Omit<NonNullable<WholeTvState['setup']>, 'tv'>) {
  return (
    <Page
      setup={
        <WholeTvSetup
          setup={{ tv: { id: 'a1', name: 'TV da sala' }, ...setup }}
          choose={press}
          send={press}
          again={press}
          cancel={press}
        />
      }
    />
  )
}

export const SetupSearch = {
  ...phone,
  render: () => <Setup step="search" nearby={['Smart TV Pro', 'Chromecast']} />,
}

export const SetupCode = {
  ...phone,
  render: () => <Setup step="wrong" nearby={[]} />,
}

export const SetupAway = {
  ...phone,
  render: () => <Setup step="away" nearby={[]} />,
}
