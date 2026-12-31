// The TV's remote on the phone (#3036, spec #3034), full screen. While the
// TV plays it opens on the player's controls (#3764, `remote-player.tsx`), and
// one button changes to the keys: what the TV takes now on top (the field it
// is on) and the keys always at the same place under it, for a thumb that
// does not look.
import { useEffect, useState, type ReactNode } from 'react'
import { Keyboard, ScrollView, View } from 'react-native'
import {
  playbackStatus,
  playbackSteps,
  type liveController,
  type RemoteFrame,
  type RemoteKey,
  type TvAccepts,
  type TvScreen,
  type TvTitle,
} from './live'
import { PageTitle, SectionTitle } from './page-parts'
import {
  FACE_BUTTON,
  titlePage,
  whereItPlays,
  type OnTv,
  type RemoteFace,
  type RemoteTitle,
  type remoteKeys,
} from './remote-control'
import {
  Countdown,
  LoadingChoices,
  PlayingGround,
  PlayingPicture,
  PlayingWords,
  RemoteControls,
  Skip,
} from './remote-player'
import type { PanelAsk, PanelFrame } from './remote-panels'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Text } from './ui/text'
import { useRemoteFace } from './use-remote-face'
import { useRemotePanel } from './use-remote-panel'
import { useViewport } from './viewport-root'

export type RemoteViewProps = {
  /** The TV's name; none while the phone controls none. */
  tv?: string
  screen?: TvScreen
  frame?: RemoteFrame
  /** The title it plays, once this phone read it. */
  title?: RemoteTitle
  playback: ReturnType<typeof liveController>
  /** What the TV takes, its panels among it. */
  accepts?: readonly TvAccepts[]
  /** The panel of its player that the TV said last, and what asks for one. */
  panel?: PanelFrame
  ask: (ask: PanelAsk) => void
  keys: ReturnType<typeof remoteKeys>
  volume: (change: 'up' | 'down' | 'mute') => void
  write: (value: string) => void
  submit: () => void
  /** Presses a button of the TV's loading screen (#3999), by its words. */
  choose: (words: string) => void
  back: () => void
  /** Stops controlling the TV, which still remembers the phone. */
  leave: () => void
  /** Opens the page of what plays on this phone. */
  openTitle: (page: NonNullable<ReturnType<typeof titlePage>>) => void
  /** Ver aqui (#3767): what plays goes on on this phone. */
  watchHere: (title: TvTitle) => void
  /** The TVs to choose from, with none in control. */
  picker: ReactNode
  /** The keys go to the TV outside Finder (#3145), which says nothing of a
   * field or a film there; `muted`: its sound, as it said last. */
  outside?: { muted?: boolean }
  /** What there is of the whole TV's remote, under the rest. */
  whole?: ReactNode
  /** Its setup, in place of everything else. */
  setup?: ReactNode
}

/** A phone this low, or one lying down, gets lower keys. */
const SHORT = 720

export function RemoteView(props: RemoteViewProps) {
  const { tv, screen, frame, keys, title, back, leave, outside, setup } = props
  const typing = useKeyboardShown()
  const { width, height } = useViewport()
  // Lying down, the keys go beside the rest.
  const beside = width > height
  const controlled = tv !== undefined && !outside
  const now = useRemoteFace(
    keys,
    screen,
    controlled && !setup ? frame : undefined,
  )
  const { face, playing, loading } = now
  const film = playing ?? loading
  const onPlayer = tv !== undefined && face === 'player' && film
  const change = film && !typing && (
    <FaceButton face={face} press={now.change} beside={beside} />
  )
  return (
    <View className="flex-1 bg-canvas">
      {onPlayer && beside && <PlayingGround title={title} />}
      <View
        className={
          'flex-row items-center justify-between gap-2 px-gutter py-2' +
          // The system's largest text takes a second line.
          (beside ? '' : ' flex-wrap') +
          (onPlayer ? '' : ' border-b border-line')
        }
      >
        <Button
          variant="quiet"
          onPress={back}
          accessibilityLabel="Fechar o controle"
        >
          <Text className="text-brand-ink">‹ Fechar</Text>
        </Button>
        {onPlayer && beside && (
          <PlayingWords
            tv={tv}
            playing={film}
            loading={waitsForFile(now)}
            title={title}
            beside
          />
        )}
        {beside && change}
        {tv !== undefined && (
          <Button variant="quiet" onPress={leave}>
            <Text>Sair do controle</Text>
          </Button>
        )}
      </View>
      {onPlayer ? (
        playing ? (
          <PlayerFace
            {...props}
            {...now}
            tv={tv}
            playing={playing}
            beside={beside}
          />
        ) : (
          <PlayerFrame
            tv={tv}
            film={film}
            loading
            title={title}
            note={now.note}
            beside={beside}
          >
            <View className={beside ? 'flex-1 justify-center' : undefined}>
              <LoadingChoices
                choices={loading?.choices}
                choose={props.choose}
              />
            </View>
          </PlayerFrame>
        )
      ) : (
        <KeysFace
          {...props}
          now={now}
          typing={typing}
          short={height < SHORT}
          beside={beside}
        />
      )}
      {!beside && change && (
        <View className="border-t border-line px-gutter py-2">{change}</View>
      )}
    </View>
  )
}

type Now = ReturnType<typeof useRemoteFace>

/** The TV opens the title, or its picture stopped for the file. */
const waitsForFile = ({ playing, loading }: Now) =>
  playing ? !!playing.buffering : !!loading

/** The one button between the two faces, always at the same place: the foot
 * of a phone held up, the top bar of one lying down. */
function FaceButton({
  face,
  press,
  beside,
}: {
  face: RemoteFace
  press: () => void
  beside: boolean
}) {
  return (
    <Button
      variant={beside ? 'quiet' : 'secondary'}
      onPress={press}
      className="items-center"
    >
      <Text>{FACE_BUTTON[face]}</Text>
    </Button>
  )
}

/** What the controls take under the picture, on a phone held up. */
const CONTROLS = 480

function PlayerFace({
  tv,
  playing,
  title,
  note,
  playback,
  panel,
  accepts,
  ask,
  volume,
  screen,
  openTitle,
  watchHere,
  loading,
  choose,
  beside,
}: RemoteViewProps & {
  tv: string
  playing: NonNullable<Now['playing']>
  loading?: Now['loading']
  note?: string
  beside: boolean
}) {
  const opened = useRemotePanel(ask, panel, accepts)
  const page = titlePage(playing, title)
  const controls = (
    <RemoteControls
      playing={playing}
      playback={playback}
      mute={() => volume('mute')}
      muted={screen?.volume?.muted}
      panel={opened}
      more={page && (() => openTitle(page))}
      watchHere={watchHere}
      beside={beside}
    />
  )
  return (
    <PlayerFrame
      tv={tv}
      film={playing}
      loading={playing.buffering}
      title={title}
      note={note}
      skip={<Skip playing={playing} playback={playback} />}
      beside={beside}
    >
      <LoadingChoices
        choices={loading?.choices}
        choose={choose}
        inRow={beside}
      />
      {controls}
    </PlayerFrame>
  )
}

/** The picture on top and the controls at the foot, under the thumb; lying
 * down, the player's own place for each. While a title loads, only what the
 * TV's loading screen offers. */
function PlayerFrame({
  tv,
  film,
  loading,
  title,
  note,
  skip,
  beside,
  children,
}: Pick<RemoteViewProps, 'title'> & {
  tv: string
  film: OnTv
  loading?: boolean
  note?: string
  skip?: ReactNode
  beside: boolean
  children?: ReactNode
}) {
  const { width, height } = useViewport()
  const said = note && <Note>{note}</Note>
  if (beside)
    return (
      <View className="flex-1 px-gutter pb-2">
        {said}
        {children}
      </View>
    )
  // A short phone gives the picture's height to the controls.
  const picture = Math.min((width * 9) / 16, Math.max(96, height - CONTROLS))
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
      <View className="overflow-hidden bg-sunken" style={{ height: picture }}>
        <PlayingPicture title={title} />
        {skip}
      </View>
      <View className="grow justify-between gap-4 p-gutter">
        <View className="gap-group">
          <PlayingWords
            tv={tv}
            playing={film}
            loading={loading}
            title={title}
          />
          {said}
        </View>
        <View className="gap-4">{children}</View>
      </View>
    </ScrollView>
  )
}

const Note = ({ children }: { children: string }) => (
  <Text accessibilityRole="alert" className="text-fg-2">
    {children}
  </Text>
)

function KeysFace({
  now,
  typing,
  short,
  beside,
  ...props
}: RemoteViewProps & {
  now: Now
  typing: boolean
  short: boolean
  beside: boolean
}) {
  const { tv, picker, outside, whole, setup } = props
  return (
    <View className={beside ? 'flex-1 flex-row' : 'flex-1'}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerClassName="gap-4 p-gutter"
      >
        {setup ?? (
          <>
            <PageTitle>{tv ?? 'Controlar TV'}</PageTitle>
            {tv === undefined
              ? picker
              : !outside && <Taken {...props} {...now} />}
            {whole}
          </>
        )}
      </ScrollView>
      {/* The keyboard needs the room, and she is not pressing keys then. */}
      {tv !== undefined && !typing && !setup && (
        <Keys {...props} short={short} beside={beside} />
      )}
    </View>
  )
}

function useKeyboardShown() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const listeners = [
      Keyboard.addListener('keyboardDidShow', () => setShown(true)),
      Keyboard.addListener('keyboardDidHide', () => setShown(false)),
    ]
    return () => {
      for (const listener of listeners) listener.remove()
    }
  }, [])
  return shown
}

/** What the TV takes now besides the keys. */
function Taken({
  tv = 'TV',
  note,
  field,
  playing,
  loading,
  waiting,
  idle,
  title,
  playback,
  write,
  submit,
  choose,
}: RemoteViewProps & Now) {
  return (
    <>
      {waiting && (
        <Text className="text-fg-2">
          Esperando a TV. Se as setas não funcionarem, atualize o Finder nela.
        </Text>
      )}
      {note && <Note>{note}</Note>}
      {field && (
        // Another field starts empty: the TV never says what one holds.
        <TvField
          key={JSON.stringify(field)}
          field={field}
          write={write}
          submit={submit}
        />
      )}
      {playing && (
        <View>
          {title && <Text variant="h3">{title.title}</Text>}
          <Text className="tabular-nums text-fg-2">
            {playbackStatus({ ...playing, source: undefined })}
          </Text>
        </View>
      )}
      {loading && !playing && (
        <View>
          {title && <Text variant="h3">{title.title}</Text>}
          <Text className="text-fg-2">
            {loading.pick ?? whereItPlays(tv, true)}
          </Text>
        </View>
      )}
      <LoadingChoices choices={loading?.choices} choose={choose} overKeys />
      {playing?.countdown !== undefined && (
        <Countdown steps={playbackSteps(playing, playback)} overKeys />
      )}
      {idle && (
        <Text className="text-fg-2">
          Use as setas para andar pela TV. Num campo de texto, o teclado do
          celular aparece aqui.
        </Text>
      )}
    </>
  )
}

/** Types in the field the TV is on. What she types goes to the TV and
 * nowhere else. */
function TvField({
  field,
  write,
  submit,
}: {
  field: NonNullable<TvScreen['field']>
  write: (value: string) => void
  submit: () => void
}) {
  const [value, setValue] = useState('')
  const name = field.label || 'Texto'
  function send() {
    submit()
    if (field.secret) setValue('')
  }
  return (
    <View className="gap-2">
      <SectionTitle>{name}</SectionTitle>
      <Input
        accessibilityLabel={`${name}, na TV`}
        placeholder="Digite aqui para escrever na TV"
        value={value}
        onChangeText={(text) => {
          setValue(text)
          write(text)
        }}
        onSubmitEditing={send}
        maxLength={500}
        returnKeyType="go"
        secureTextEntry={field.secret}
        keyboardType={field.numeric ? 'number-pad' : 'default'}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        importantForAutofill="no"
      />
      <Button onPress={send} accessibilityLabel="Enviar na TV">
        <Text>Enviar</Text>
      </Button>
    </View>
  )
}

/** The keys: the arrows around OK, Voltar and Início, and the volume. */
function Keys({
  keys,
  volume,
  screen,
  outside,
  short,
  beside,
}: RemoteViewProps & { short: boolean; beside: boolean }) {
  const key = (name: RemoteKey) => ({
    onPressIn: () => keys.down(name),
    onPressOut: () => keys.up(name),
    onPress: () => keys.press(name),
  })
  // Lying down there is no height for a row of theirs: Voltar and Início go
  // beside the arrow down.
  const low = short && beside
  const pad = 'm-0 w-[84px] items-center ' + (short ? 'h-[50px]' : 'h-[70px]')
  const wide = 'm-0 flex-1 items-center ' + (short ? 'h-[50px]' : 'h-14')
  const arrow = (name: 'up' | 'down' | 'left' | 'right', label: string) => (
    <Button {...key(name)} accessibilityLabel={label} className={pad}>
      <Chevron to={name} />
    </Button>
  )
  const muted = outside ? outside.muted : screen?.volume?.muted
  const back = (
    <Button
      {...key('back')}
      accessibilityLabel="Voltar, na TV"
      className={low ? pad : wide}
    >
      <Text>Voltar</Text>
    </Button>
  )
  const home = (
    <Button
      {...key('home')}
      accessibilityLabel="Início, na TV"
      className={low ? pad : wide}
    >
      <Text>Início</Text>
    </Button>
  )
  return (
    <View
      className={
        'gap-3 border-line px-gutter ' +
        (low ? 'py-2 ' : 'pb-4 pt-3 ') +
        (beside ? 'w-[360px] border-l' : 'border-t')
      }
    >
      <View className="items-center gap-1.5">
        {arrow('up', 'Para cima')}
        <View className="flex-row gap-1.5">
          {arrow('left', 'Para a esquerda')}
          <Button
            variant="primary"
            {...key('ok')}
            accessibilityLabel="OK"
            className={pad}
          >
            <Text>OK</Text>
          </Button>
          {arrow('right', 'Para a direita')}
        </View>
        <View className="flex-row gap-1.5">
          {low && back}
          {arrow('down', 'Para baixo')}
          {low && home}
        </View>
      </View>
      {!low && (
        <View className="flex-row gap-2">
          {back}
          {home}
        </View>
      )}
      <View className="flex-row gap-2">
        <Button
          onPress={() => volume('down')}
          accessibilityLabel="Abaixar o volume da TV"
          className={wide}
        >
          <Text>Vol −</Text>
        </Button>
        <Button
          onPress={() => volume('mute')}
          selected={muted}
          accessibilityState={{ selected: !!muted }}
          accessibilityLabel={muted ? 'Ligar o som da TV' : 'Tirar o som da TV'}
          className={wide}
        >
          <Text>{muted ? 'Sem som' : 'Mudo'}</Text>
        </Button>
        <Button
          onPress={() => volume('up')}
          accessibilityLabel="Aumentar o volume da TV"
          className={wide}
        >
          <Text>Vol +</Text>
        </Button>
      </View>
    </View>
  )
}

const TURN = { up: '45deg', right: '135deg', down: '225deg', left: '315deg' }

/** An arrow's drawing: two sides of a square on its corner. */
function Chevron({ to }: { to: keyof typeof TURN }) {
  return (
    <View
      className="pointer-events-none size-4 border-l-[3px] border-t-[3px] border-fg"
      style={{ transform: [{ rotate: TURN[to] }] }}
    />
  )
}
