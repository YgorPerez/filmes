import { useState, type ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { PhonePage, Routes } from './phone-page'
import type { SessionRow } from './session-list'
import { SessionsScreen } from './sessions-screen'
import { framed, phone } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { storySessions } from './story-sessions'
import { pageOwner } from './tab-pages'

// The phone's tabs (#3416): a page she comes back to is as she left it and
// reads its list again, and nothing of one person stays for the next.

export default {
  title: 'Screens/Abas',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

type Play = {
  canvas: {
    findByText: (text: string | RegExp) => Promise<HTMLElement>
    findByLabelText: (text: string) => Promise<HTMLElement>
    queryByText: (text: string | RegExp) => HTMLElement | null
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

function Step({ name, go }: { name: string; go: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={go}
    >
      <Text className="text-body text-fg">{name}</Text>
    </Pressable>
  )
}

const row = (when: string): SessionRow => ({
  id: when,
  date: '2026-12-20',
  when,
  people: [{ person: 'ana', name: 'Ana' }],
  films: [],
  state: 'open',
})

/** Her Sessões, whose second read waits for `arrive`. */
function slowAgain() {
  const listed = (when: string) => [
    { id: when, date: '2026-12-20', row: row(when) },
  ]
  let arrive: () => void = press
  const second = new Promise<ReturnType<typeof listed>>((resolve) => {
    arrive = () => resolve(listed('Hoje'))
  })
  const reads = [Promise.resolve(listed('Ontem')), second]
  return {
    arrive: () => arrive(),
    access: {
      ...storySessions({ listed: [] }),
      sessions: () => reads.shift() ?? second,
    },
  }
}

function Again() {
  const [visit, setVisit] = useState(1)
  const [{ access, arrive }] = useState(slowAgain)
  return (
    <ScreenFrame television={false} tab="sessions">
      <Step name="Voltar à aba" go={() => setVisit(visit + 1)} />
      <Step name="Chegar" go={arrive} />
      <SessionsScreen
        access={access}
        visit={visit}
        tv={false}
        ask={press}
        back={press}
        enter={press}
        open={press}
      />
    </ScreenFrame>
  )
}

/** Back on the tab: the old list stays until the new one comes. */
export const ReadAgain = {
  ...phone,
  render: () => <Again />,
  play: async ({ canvas, userEvent }: Play) => {
    await canvas.findByText(/Ontem/)
    await userEvent.click(await canvas.findByLabelText('Voltar à aba'))
    if (!canvas.queryByText(/Ontem/)) throw Error('the page was emptied')
    await userEvent.click(await canvas.findByLabelText('Chegar'))
    await canvas.findByText(/Hoje/)
    if (canvas.queryByText(/Ontem/)) throw Error('the old list stayed')
  },
}

/** A page with something of its own: what she typed, scrolled or read. */
function Kept({ name }: { name: string }) {
  const [taps, tap] = useState(0)
  return <Step name={`${name}: ${taps}`} go={() => tap(taps + 1)} />
}

const ANA = { household: 'casa', person: 'ana', account: 'ana' }

function Pages() {
  const [who, setWho] = useState(ANA)
  const [path, setPath] = useState('/amigos')
  const [screen, setScreen] = useState({ kind: 'friends', of: 'Ana' })
  const draw = (page: object): ReactNode => (
    <Kept name={`Amigos de ${(page as typeof screen).of}`} />
  )
  const other = (next: Partial<typeof ANA>) => () => {
    setWho({ ...who, ...next })
    setPath('/')
  }
  return (
    <View className="gap-3 p-4">
      <Step name="Início" go={() => setPath('/')} />
      <Step
        name="Amigos"
        go={() => {
          setPath('/amigos')
          setScreen({ kind: 'friends', of: who.person })
        }}
      />
      <Step name="Outro perfil" go={other({ person: 'teo' })} />
      <Step name="Outra Casa" go={other({ household: 'outra' })} />
      <Step name="Outra Conta" go={other({ account: 'teo' })} />
      <Routes
        value={{
          path,
          owner: pageOwner(who.household, who.person, who.account),
          screen,
          framed: draw,
          transient: undefined,
          inShell: true,
          chrome: { tabs: null, offline: undefined },
        }}
      >
        <PhonePage path="/amigos" />
      </Routes>
    </View>
  )
}

const used = async ({ canvas, userEvent }: Play) => {
  await userEvent.click(await canvas.findByLabelText('Amigos de Ana: 0'))
  await canvas.findByText('Amigos de Ana: 1')
}

/** Another tab and back: the same page, with what she did on it. */
export const KeptPage = {
  ...phone,
  render: () => <Pages />,
  play: async (play: Play) => {
    await used(play)
    await play.userEvent.click(await play.canvas.findByLabelText('Início'))
    await play.canvas.findByText('Amigos de Ana: 1')
    await play.userEvent.click(await play.canvas.findByLabelText('Amigos'))
    await play.canvas.findByText('Amigos de ana: 1')
  },
}

const dropped = (change: string) => ({
  ...phone,
  render: () => <Pages />,
  play: async (play: Play) => {
    await used(play)
    await play.userEvent.click(await play.canvas.findByLabelText(change))
    if (play.canvas.queryByText('Amigos de Ana: 1'))
      throw Error('her page stayed')
    await play.userEvent.click(await play.canvas.findByLabelText('Amigos'))
    // Drawn from nothing, for who is there now.
    await play.canvas.findByText(
      `Amigos de ${change === 'Outro perfil' ? 'teo' : 'ana'}: 0`,
    )
  },
})

export const AnotherProfile = dropped('Outro perfil')
export const AnotherCasa = dropped('Outra Casa')
export const AnotherConta = dropped('Outra Conta')
