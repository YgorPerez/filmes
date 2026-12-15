import {
  clockText,
  liveController,
  playbackButtons,
  type RemoteFrame,
} from './live'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Alert,
  AppRegistry,
  AppState,
  Linking,
  BackHandler,
  DeviceEventEmitter,
  Image,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import {
  finderClient,
  phoneAction,
  type PhonePlayback,
  type Home,
  type Profile,
  type ShelfData,
} from './client'
import { Shelf, FilmIdentity, type Film } from './screens'

const device: {
  television: boolean
  view(body: string): void
  control(action: string, body: string): void
  call(action: string, body: string | null): Promise<string>
} = NativeModules.FinderDevice
async function request(action: string, body?: { person: string }) {
  return JSON.parse(
    await device.call(action, body ? JSON.stringify(body) : null),
  )
}
const client = finderClient(request)
type Screen =
  | { kind: 'start' }
  | { kind: 'error' }
  | Home
  | { kind: 'empty'; person: string }
  | { kind: 'shelf'; shelf: ShelfData; film?: Film; person: string }

function Choice({
  onPress,
  children,
  preferred = false,
  width,
}: {
  onPress: () => void
  children: ReactNode
  preferred?: boolean
  width?: number
}) {
  return (
    <Pressable
      focusable
      hasTVPreferredFocus={preferred}
      onPress={onPress}
      style={({ pressed, focused }) => ({
        width,
        padding: 10,
        borderRadius: 12,
        borderWidth: 3,
        borderColor: focused ? '#ffcb6b' : 'transparent',
        backgroundColor: pressed ? '#9b1843' : '#2c1f28',
        gap: 8,
      })}
    >
      {children}
    </Pressable>
  )
}
const label = { color: 'white', fontSize: 18 }
function Cover({ film }: { film: Film }) {
  return film.poster ? (
    <Image
      source={{ uri: film.poster }}
      style={{ aspectRatio: 2 / 3, width: '100%', borderRadius: 6 }}
    />
  ) : null
}

const { home } = client

function PhoneRemote({
  film,
  household,
  person,
}: {
  film?: Film
  household: string
  person: string
}) {
  const [frame, setFrame] = useState<RemoteFrame>()
  const [remote] = useState(() =>
    liveController((message) =>
      device.control('send', JSON.stringify(message)),
    ),
  )
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderControl',
      (data: string) => {
        const next = JSON.parse(data) as RemoteFrame
        remote.receive(next)
        setFrame(next)
      },
    )
    return () => {
      listener.remove()
      device.control('close', '')
    }
  }, [remote])
  function action(title: string, run: () => void) {
    return (
      <Choice key={title} onPress={run}>
        <Text style={label}>{title}</Text>
      </Choice>
    )
  }
  if (!frame || frame.type === 'closed')
    return (
      <>
        {frame && <Text style={label}>Controle desconectado.</Text>}
        {action('Controlar uma TV', () =>
          device.control(
            'open',
            JSON.stringify({ type: 'list', household, person }),
          ),
        )}
      </>
    )
  return (
    <View style={{ gap: 8 }}>
      {frame.type === 'list' &&
        (frame.ids.length ? (
          frame.ids.map((id) =>
            action('TV ' + id.slice(-4).toUpperCase(), () =>
              device.control(
                'send',
                JSON.stringify({ type: 'request', household, person, id }),
              ),
            ),
          )
        ) : (
          <Text style={label}>Nenhuma TV em reprodução.</Text>
        ))}
      {frame.type === 'waiting' && (
        <Text style={label}>
          Confirme o controle {frame.controller.slice(-4).toUpperCase()} na TV.
        </Text>
      )}
      {frame.type === 'ready' &&
        (film ? (
          action('Assistir na TV · ' + film.title, () => remote.start(film.id))
        ) : (
          <Text style={label}>Escolha um filme para assistir na TV.</Text>
        ))}
      {frame.type === 'idle' && (
        <Text style={label}>Sem reprodução na TV.</Text>
      )}
      {frame.type === 'state' && (
        <>
          <Text style={label}>
            {frame.playing ? 'Em reprodução' : 'Em pausa'} ·{' '}
            {clockText(frame.position)} / {clockText(frame.duration)}
          </Text>
          {playbackButtons(frame, remote).map(({ label: title, run }) =>
            action(title, run),
          )}
        </>
      )}
      {action('Sair do controle', () => {
        device.control('close', '')
        setFrame(undefined)
      })}
    </View>
  )
}

function Finder() {
  const [playback, setPlayback] = useState<PhonePlayback>()
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderPlayback',
      (data: string) => {
        setPlayback(JSON.parse(data) as PhonePlayback)
      },
    )
    return () => listener.remove()
  }, [])
  const [household, setHousehold] = useState('')
  const [screen, setScreen] = useState<Screen>({ kind: 'start' })
  const scroll = useRef<ScrollView>(null)
  const page = screen.kind === 'shelf' && screen.film ? 'film' : screen.kind
  useEffect(() => {
    if (!device.television && page === 'film')
      scroll.current?.scrollTo({ y: 0, animated: false })
  }, [page])
  const { width } = useWindowDimensions()
  const gutter = Platform.isTV ? 48 : 20
  const columns = Platform.isTV ? 5 : width > 600 ? 4 : 2
  const cardWidth = Math.floor(
    (width - 2 * gutter - (columns - 1) * 12) / columns,
  )
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [selected, setSelected] = useState<string>()
  const open = useCallback(async (load: () => Promise<Screen>) => {
    setScreen({ kind: 'start' })
    try {
      setScreen(await load())
    } catch {
      setScreen({ kind: 'error' })
    }
  }, [])
  useEffect(() => {
    let active = true
    void home().then(
      (result) => {
        if (active) setScreen(result)
      },
      () => {
        if (active) setScreen({ kind: 'error' })
      },
    )
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (screen.kind !== 'pair' || device.television) return
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void open(() => client.resume(screen))
    })
    return () => subscription.remove()
  }, [screen, open])
  function back() {
    if (screen.kind !== 'shelf' && screen.kind !== 'empty') return false
    if (screen.kind === 'shelf' && screen.film)
      setScreen({ ...screen, film: undefined })
    else setScreen({ kind: 'profiles', profiles, household })
    return true
  }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', back)
    return () => listener.remove()
  })
  function button(text: string, action: () => void) {
    return (
      <Choice preferred onPress={action}>
        <Text style={label}>{text}</Text>
      </Choice>
    )
  }
  function content() {
    switch (screen.kind) {
      case 'start':
        return (
          <View
            style={{
              height: 160,
              backgroundColor: '#2c1f28',
              borderRadius: 12,
            }}
          />
        )
      case 'error':
        return button('Tentar novamente', () => void open(home))
      case 'empty':
        return button('Sem filmes. Voltar aos perfis', back)
      case 'pair':
        return (
          <>
            {device.television ? (
              <>
                {screen.qr && (
                  <Image
                    source={{ uri: screen.qr }}
                    style={{ width: 164, height: 164 }}
                  />
                )}
                <Text style={label}>
                  Leia o QR ou abra {screen.url}. Para receber comandos, marque
                  Android TV ou Fire TV Stick.
                </Text>
              </>
            ) : (
              <>
                <Text style={label}>
                  Entre no navegador, confira o código e escolha sua Casa.
                  Depois volte ao Finder.
                </Text>
                {button('Entrar com Google', () => {
                  void Linking.openURL(screen.url).catch(() =>
                    Alert.alert('Não foi possível abrir o navegador.'),
                  )
                })}
              </>
            )}
            <Text style={{ color: '#ffcb6b', fontSize: 36 }}>
              {screen.code}
            </Text>
            <Choice
              preferred={device.television}
              onPress={() => void open(() => client.resume(screen))}
            >
              <Text style={label}>Já confirmei</Text>
            </Choice>
          </>
        )
      case 'profiles':
        return (
          <>
            <Text style={label}>Quem está assistindo?</Text>
            {screen.profiles.map(({ person, name }, i) => (
              <Choice
                key={person}
                preferred={!i}
                onPress={() =>
                  void open(async () => {
                    setProfiles(screen.profiles)
                    setHousehold(screen.household)
                    setSelected(undefined)
                    const shelf = await client.shelf(person)
                    return shelf
                      ? { kind: 'shelf', shelf, person }
                      : { kind: 'empty', person }
                  })
                }
              >
                <Text style={label}>{name}</Text>
              </Choice>
            ))}
            <Choice
              onPress={() =>
                Alert.alert(
                  'Sair deste aparelho?',
                  'Você vai precisar de um novo código para entrar.',
                  [
                    { text: 'Cancelar', style: 'cancel' },
                    {
                      text: 'Sair',
                      onPress: () =>
                        void open(async () => {
                          await request('sair')
                          setPlayback(undefined)
                          return home()
                        }),
                    },
                  ],
                )
              }
            >
              <Text style={label}>Sair deste aparelho</Text>
            </Choice>
          </>
        )
      case 'shelf': {
        const { shelf, film } = screen
        const view = (id?: string) =>
          device.view(
            JSON.stringify({
              household,
              attendees: [screen.person],
              film: id,
              resume:
                playback &&
                playback.person === screen.person &&
                playback.film === id &&
                playback.position > 0
                  ? playback
                  : undefined,
              films: device.television
                ? shelf.films.map(({ id, title }) => ({ id, title }))
                : [],
            }),
          )
        if (film)
          return (
            <>
              {button('Voltar para ' + shelf.title, back)}
              <View style={{ flexDirection: 'row', gap: 16 }}>
                {film.poster && (
                  <View style={{ width: Math.min(180, width / 3) }}>
                    <Cover film={film} />
                  </View>
                )}
                <FilmIdentity
                  heading="h1"
                  film={{
                    ...film,
                    facts: [
                      film.year,
                      film.runtimeMinutes && film.runtimeMinutes + ' min',
                      film.genres?.join(', '),
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  }}
                />
              </View>
              <Choice onPress={() => view(film.id)}>
                <Text style={label}>
                  {device.television
                    ? 'Assistir nesta TV'
                    : phoneAction(playback, screen.person, film.id)}
                </Text>
              </Choice>
              {film.synopsis && <Text style={label}>{film.synopsis}</Text>}
            </>
          )
        return (
          <>
            <Choice onPress={back}>
              <Text style={label}>Voltar aos perfis</Text>
            </Choice>
            <Text accessibilityRole="header" style={label}>
              {shelf.title}
            </Text>
            {device.television && (
              <Choice onPress={() => view()}>
                <Text style={label}>Receber do celular</Text>
              </Choice>
            )}
            <Shelf
              films={shelf.films}
              grid={(items, render) => items.map(render)}
              card={(item) => (
                <Choice
                  key={item.id}
                  width={cardWidth}
                  preferred={item.id === (selected ?? shelf.films[0].id)}
                  onPress={() => {
                    setSelected(item.id)
                    setScreen({ ...screen, film: item })
                  }}
                >
                  <Cover film={item} />
                  <Text style={label}>{item.title}</Text>
                  {item.year != null && (
                    <Text style={{ color: '#d8ccd0' }}>{item.year}</Text>
                  )}
                </Choice>
              )}
            />
          </>
        )
      }
    }
  }
  return (
    <ScrollView
      ref={scroll}
      key={device.television ? page : screen.kind}
      style={{ backgroundColor: '#130c10' }}
      contentContainerStyle={{
        paddingHorizontal: gutter,
        paddingVertical: 48,
        gap: 16,
      }}
    >
      <Text style={{ color: '#ff779e', fontSize: 24, fontWeight: 'bold' }}>
        Finder
      </Text>
      {(screen.kind === 'shelf' || screen.kind === 'empty') &&
        !device.television && (
          <PhoneRemote
            film={screen.kind === 'shelf' ? screen.film : undefined}
            household={household}
            person={screen.person}
          />
        )}
      <View key={page} style={{ gap: 16 }}>
        {content()}
      </View>
    </ScrollView>
  )
}
AppRegistry.registerComponent('Finder', () => Finder)
