import { useState, type ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useArrived, useFollowPage } from './follow-page'
import { deviceDestinations } from './navigation'
import { PhonePage, Routes } from './phone-page'
import { PhoneTabs } from './phone-tabs'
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
  const [changing, change] = useState(false)
  const draw = (page: object): ReactNode => (
    <Kept name={`Amigos de ${(page as typeof screen).of}`} />
  )
  /** Another profile on its way in, with no page of its own yet. */
  const waits = (is: boolean) => () => change(is)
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
      <Step name="Trocar" go={waits(true)} />
      <Step name="Não abriu" go={waits(false)} />
      <Step name="Outro perfil" go={other({ person: 'teo' })} />
      <Step name="Outra Casa" go={other({ household: 'outra' })} />
      <Step name="Outra Conta" go={other({ account: 'teo' })} />
      <Routes
        value={{
          path: changing ? undefined : path,
          owner: changing
            ? undefined
            : pageOwner(who.household, who.person, who.account),
          screen,
          framed: draw,
          transient: undefined,
          nobody: changing,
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

/** While another profile comes in, nothing of whoever was in is under the
 * wait (#3671), and it does not come back as it was. */
export const NothingUnderTheWait = {
  ...phone,
  render: () => <Pages />,
  play: async (play: Play) => {
    await used(play)
    await play.userEvent.click(await play.canvas.findByLabelText('Trocar'))
    if (play.canvas.queryByText(/^Amigos de/))
      throw Error('her page is under the wait')
    await play.userEvent.click(await play.canvas.findByLabelText('Não abriu'))
    await play.canvas.findByText('Amigos de Ana: 0')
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

/** A router as Expo Router's: `push` and `dispatch` wait in a queue that is
 * emptied once a drawing is on the screen, `dispatchSync` does not. */
function useQueuedRouter() {
  const [state, setState] = useState(ROUTER)
  const later = (next: typeof ROUTER) => void setTimeout(() => setState(next))
  const over = (path: string) => () => later({ ...state, over: path })
  const reset = (action: object) => {
    const { payload } = action as { payload: typeof ROUTER }
    return { ...payload, over: undefined }
  }
  const { name } = state.routes[state.index]!
  return {
    pathname: state.over ?? (name === 'index' ? '/' : `/${name}`),
    router: {
      push: over('/filme/tt1'),
      dismissTo: over('/filme/tt1'),
      replace: over('/filme/tt1'),
    },
    container: {
      getRootState: () => state,
      dispatch: (action: object) => later(reset(action)),
      dispatchSync: (action: object) => setState(reset(action)),
    } as unknown as Parameters<typeof useFollowPage>[0]['container'],
  }
}

const ROUTER = {
  type: 'tab',
  key: 'tabs',
  index: 0,
  routes: [{ key: 'i', name: 'index' }],
  over: undefined as string | undefined,
}

const NAMES: Readonly<Record<string, string>> = {
  '/': 'Início',
  '/amigos': 'Amigos',
  '/filme/tt1': 'Título',
}

function Following() {
  const [asked, ask] = useState('/')
  const { pathname, router, container } = useQueuedRouter()
  const seen = useArrived(asked, Object.is, asked, pathname, false)
  useFollowPage({ path: asked, pathname, router, container })
  return (
    <View className="gap-3 p-4">
      {['/', '/amigos', '/filme/tt1'].map((path) => (
        <Step
          key={path}
          name={`Ir para ${NAMES[path]}`}
          // As an answer that came, or a tap on the phone: not a click of
          // the browser, whose effects React runs at once.
          go={() => void setTimeout(() => ask(path))}
        />
      ))}
      <Text testID="lit" className="text-body text-fg">
        {NAMES[seen]}
      </Text>
      <Text testID="page" className="text-body text-fg">
        {NAMES[pathname]}
      </Text>
    </View>
  )
}

/** Each drawing has the lit tab and the page of the same place: the page she
 * was leaving came back under the next one's tab. */
export const OneDrawing = {
  ...phone,
  render: () => <Following />,
  play: async ({ canvas, userEvent }: Play) => {
    const read = (id: string) =>
      document.querySelector(`[data-testid=${id}]`)?.textContent
    await canvas.findByLabelText('Ir para Início')
    const drawn: string[] = []
    const observer = new MutationObserver(() =>
      drawn.push(`${read('lit')} > ${read('page')}`),
    )
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    })
    for (const name of ['Amigos', 'Título', 'Início', 'Título', 'Amigos']) {
      await userEvent.click(await canvas.findByLabelText(`Ir para ${name}`))
      for (let i = 0; i < 50 && read('page') !== name; i++)
        await new Promise(requestAnimationFrame)
      if (read('page') !== name) throw Error(`${name} never came`)
    }
    observer.disconnect()
    const mixed = drawn.filter((pair) => new Set(pair.split(' > ')).size > 1)
    if (mixed.length) throw Error(`Drawn together: ${mixed.join(', ')}`)
  },
}

/** Her tabs over a page that takes its tab from the same state, as the app's. */
function Tapped() {
  const [at, go] = useState('today')
  return (
    <View>
      <Text testID="open" className="text-body text-fg">
        {at}
      </Text>
      <PhoneTabs
        still={false}
        current={at}
        origin=""
        items={deviceDestinations(false).map(({ id, label, icon }) => ({
          id,
          name: label,
          icon,
          go: () => go(id),
        }))}
      />
    </View>
  )
}

/** The tapped tab is lit in a drawing of its own, before the one of the page it
 * opens (#4816): it waited for the whole page. */
export const LitBeforeThePage = {
  ...phone,
  render: () => <Tapped />,
  play: async ({ canvas }: Play) => {
    const read = () =>
      // The mark over the lit tab.
      document.querySelector('[role=tab] > .w-8')?.parentElement?.ariaLabel +
      ' > ' +
      document.querySelector('[data-testid=open]')?.textContent
    const tapped = await canvas.findByLabelText('Explorar')
    const drawn: string[] = []
    const observer = new MutationObserver(() => drawn.push(read()))
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    })
    // Out of the test's own click, which has React draw everything at once.
    setTimeout(() => tapped.click())
    for (let i = 0; i < 50 && read() !== 'Explorar > explore'; i++)
      await new Promise(requestAnimationFrame)
    observer.disconnect()
    const steps = drawn.filter((step, i) => step !== drawn[i - 1])
    const lit = steps.indexOf('Explorar > today')
    if (lit < 0 || steps.at(-1) !== 'Explorar > explore')
      throw Error(`Drawn: ${steps.join(', ')}`)
  },
}
