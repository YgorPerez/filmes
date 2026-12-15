import { useEffect, useState, type ReactNode } from 'react'
import {
  AppRegistry,
  BackHandler,
  Image,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { finderClient, type Profile, type ShelfData } from './client'
import { Shelf, FilmIdentity, type Film } from './screens'

const device: { call(action: string, body: string | null): Promise<string> } =
  NativeModules.FinderDevice
async function request(action: string, body?: { person: string }) {
  return JSON.parse(
    await device.call(action, body ? JSON.stringify(body) : null),
  )
}
const client = finderClient(request)
type Screen =
  | { kind: 'start' }
  | { kind: 'error' }
  | { kind: 'pair'; code: string; url: string }
  | { kind: 'profiles'; profiles: Profile[] }
  | { kind: 'empty' }
  | { kind: 'shelf'; shelf: ShelfData; film?: Film }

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

async function home(): Promise<Screen> {
  try {
    const people = await client.profiles()
    return { kind: 'profiles', profiles: people }
  } catch (error) {
    if (!(error instanceof Object && 'code' in error && error.code === 'pair'))
      throw error
    const { code, url } = await request('codigo')
    return { kind: 'pair', code, url }
  }
}

function Finder() {
  const [screen, setScreen] = useState<Screen>({ kind: 'start' })
  const { width } = useWindowDimensions()
  const gutter = Platform.isTV ? 48 : 20
  const columns = Platform.isTV ? 5 : width > 600 ? 4 : 2
  const cardWidth = Math.floor(
    (width - 2 * gutter - (columns - 1) * 12) / columns,
  )
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [selected, setSelected] = useState<string>()
  async function open(load: () => Promise<Screen>) {
    setScreen({ kind: 'start' })
    try {
      setScreen(await load())
    } catch {
      setScreen({ kind: 'error' })
    }
  }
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
  function back() {
    if (screen.kind !== 'shelf' && screen.kind !== 'empty') return false
    if (screen.kind === 'shelf' && screen.film)
      setScreen({ kind: 'shelf', shelf: screen.shelf })
    else setScreen({ kind: 'profiles', profiles })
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
            <Text style={label}>Abra {screen.url} e confirme o código</Text>
            <Text style={{ color: '#ffcb6b', fontSize: 36 }}>
              {screen.code}
            </Text>
            {button(
              'Já confirmei',
              () =>
                void open(async () =>
                  (await request('token')).status === 'pending'
                    ? screen
                    : home(),
                ),
            )}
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
                    setSelected(undefined)
                    const shelf = await client.shelf(person)
                    return shelf ? { kind: 'shelf', shelf } : { kind: 'empty' }
                  })
                }
              >
                <Text style={label}>{name}</Text>
              </Choice>
            ))}
          </>
        )
      case 'shelf': {
        const { shelf, film } = screen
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
      key={screen.kind === 'shelf' && screen.film ? 'film' : screen.kind}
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
      {content()}
    </ScrollView>
  )
}
AppRegistry.registerComponent('Finder', () => Finder)
