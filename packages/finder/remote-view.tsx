// The TV's remote on the phone (#3036, spec #3034), full screen: what the TV
// takes now on top (the field it is on, what it plays) and the keys always at
// the same place under it, for a thumb that does not look.
import { useEffect, useState, type ReactNode } from 'react'
import { Keyboard, ScrollView, View } from 'react-native'
import { clockText } from './clock'
import {
  playbackStatus,
  playbackSteps,
  type liveController,
  type Playback,
  type RemoteFrame,
  type RemoteKey,
  type TvScreen,
} from './live'
import { PageTitle, SectionTitle } from './page-parts'
import { playbackLists, remoteNow, type remoteKeys } from './remote-control'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Text } from './ui/text'
import { useViewport } from './viewport-root'

export type RemoteViewProps = {
  /** The TV's name; none while the phone controls none. */
  tv?: string
  screen?: TvScreen
  frame?: RemoteFrame
  playback: ReturnType<typeof liveController>
  keys: ReturnType<typeof remoteKeys>
  volume: (change: 'up' | 'down' | 'mute') => void
  write: (value: string) => void
  submit: () => void
  back: () => void
  /** Stops controlling the TV, which still remembers the phone. */
  leave: () => void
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
  const { tv, back, leave, picker, outside, whole, setup } = props
  const typing = useKeyboardShown()
  const { width, height } = useViewport()
  // Lying down, the keys go beside the rest.
  const beside = width > height
  return (
    <View className="flex-1 bg-canvas">
      <View className="flex-row items-center justify-between gap-2 border-b border-line px-gutter py-2">
        <Button
          variant="quiet"
          onPress={back}
          accessibilityLabel="Fechar o controle"
        >
          <Text className="text-brand-ink">‹ Fechar</Text>
        </Button>
        {tv !== undefined && (
          <Button variant="quiet" onPress={leave}>
            <Text>Sair do controle</Text>
          </Button>
        )}
      </View>
      <View className={beside ? 'flex-1 flex-row' : 'flex-1'}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
          contentContainerClassName="gap-4 p-gutter"
        >
          {setup ?? (
            <>
              <PageTitle>{tv ?? 'Controlar TV'}</PageTitle>
              {tv === undefined ? picker : !outside && <Now {...props} />}
              {whole}
            </>
          )}
        </ScrollView>
        {/* The keyboard needs the room, and she is not pressing keys then. */}
        {tv !== undefined && !typing && !setup && (
          <Keys {...props} short={height < SHORT} beside={beside} />
        )}
      </View>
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
function Now({ screen, frame, playback, write, submit }: RemoteViewProps) {
  const { note, field, playing, waiting, idle } = remoteNow(screen, frame)
  return (
    <>
      {waiting && (
        <Text className="text-fg-2">
          Esperando a TV. Se as setas não funcionarem, atualize o Finder nela.
        </Text>
      )}
      {note && (
        <Text accessibilityRole="alert" className="text-fg-2">
          {note}
        </Text>
      )}
      {field && (
        // Another field starts empty: the TV never says what one holds.
        <TvField
          key={JSON.stringify(field)}
          field={field}
          write={write}
          submit={submit}
        />
      )}
      {playing && <Playing state={playing} remote={playback} />}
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

type Remote = RemoteViewProps['playback']

function Playing({ state, remote }: { state: Playback; remote: Remote }) {
  return (
    <View className="gap-4">
      <View className="gap-1">
        <Text className="tabular-nums text-fg-2">{playbackStatus(state)}</Text>
        {state.duration > 0 && state.countdown === undefined && (
          <Progress state={state} remote={remote} />
        )}
      </View>
      <View className="flex-row flex-wrap gap-2">
        {playbackSteps(state, remote).map(({ label, run }) => (
          <Button key={label} onPress={run} className="grow">
            <Text>{label}</Text>
          </Button>
        ))}
      </View>
      {playbackLists(state, remote).map(({ label, options }) => (
        <View key={label} className="gap-2">
          <SectionTitle>{label}</SectionTitle>
          <View className="flex-row flex-wrap gap-2">
            {options.map((option) => (
              <Button
                key={option.label}
                size="chip"
                selected={option.selected}
                accessibilityState={{ selected: option.selected }}
                onPress={option.run}
              >
                <Text>{option.label}</Text>
              </Button>
            ))}
          </View>
        </View>
      ))}
    </View>
  )
}

const STEP_MS = 10_000

/** Where the title is: a touch goes there when the finger comes up, and the
 * screen reader moves it 10 seconds at a time. */
function Progress({ state, remote }: { state: Playback; remote: Remote }) {
  const { position, duration } = state
  const [width, setWidth] = useState(0)
  const [aimed, aim] = useState<number>()
  const shown = aimed ?? position
  const at = (x: number) =>
    width > 0
      ? Math.round(Math.min(1, Math.max(0, x / width)) * duration)
      : position
  const seek = (to: number) =>
    remote.command(state, 'seek', Math.min(duration, Math.max(0, to)))
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Posição"
      accessibilityValue={{
        text: `${clockText(position)} de ${clockText(duration)}`,
      }}
      accessibilityActions={[
        { name: 'increment', label: 'Avançar 10 s' },
        { name: 'decrement', label: 'Voltar 10 s' },
      ]}
      onAccessibilityAction={({ nativeEvent }) =>
        seek(
          position +
            (nativeEvent.actionName === 'increment' ? STEP_MS : -STEP_MS),
        )
      }
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={({ nativeEvent }) => aim(at(nativeEvent.locationX))}
      onResponderMove={({ nativeEvent }) => aim(at(nativeEvent.locationX))}
      onResponderRelease={({ nativeEvent }) => {
        aim(undefined)
        seek(at(nativeEvent.locationX))
      }}
      onResponderTerminate={() => aim(undefined)}
      className="min-h-control-lg justify-center"
    >
      <View className="pointer-events-none h-1.5 overflow-hidden rounded-full bg-sunken">
        <View
          className="h-full bg-fg"
          style={{ width: `${(shown / duration) * 100}%` }}
        />
      </View>
      {aimed !== undefined && (
        <Text className="pointer-events-none text-caption tabular-nums text-fg-2">
          {clockText(aimed)}
        </Text>
      )}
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
  const pad = 'm-0 w-[84px] items-center ' + (short ? 'h-[50px]' : 'h-[70px]')
  const wide = 'm-0 flex-1 items-center ' + (short ? 'h-[50px]' : 'h-14')
  const arrow = (name: 'up' | 'down' | 'left' | 'right', label: string) => (
    <Button {...key(name)} accessibilityLabel={label} className={pad}>
      <Chevron to={name} />
    </Button>
  )
  const muted = outside ? outside.muted : screen?.volume?.muted
  return (
    <View
      className={
        'gap-3 border-line px-gutter pb-4 pt-3 ' +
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
        {arrow('down', 'Para baixo')}
      </View>
      <View className="flex-row gap-2">
        <Button
          {...key('back')}
          accessibilityLabel="Voltar, na TV"
          className={wide}
        >
          <Text>Voltar</Text>
        </Button>
        <Button
          {...key('home')}
          accessibilityLabel="Início, na TV"
          className={wide}
        >
          <Text>Início</Text>
        </Button>
      </View>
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
