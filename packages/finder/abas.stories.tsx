import { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useArrived, useFollowPage } from './follow-page'
import { PhonePage, Routes } from './phone-page'
import type { SessionRow } from './session-list'
import { SessionsScreen } from './sessions-screen'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { StackedPages } from './stacked-pages'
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
  const [state, setState] = useState(routerAt('index'))
  const later = (next: typeof state) => void setTimeout(() => setState(next))
  const title = () => later(routerAt(state.at, '/filme/tt1'))
  const after = (action: { type: string; payload: object }) =>
    action.type === 'PUSH'
      ? routerAt(state.at, '/filme/tt1')
      : routerAt(tabOf(action.payload as typeof state))
  return {
    pathname: state.over ?? (state.at === 'index' ? '/' : `/${state.at}`),
    router: { push: title, dismissTo: title, replace: title },
    container: {
      getRootState: () => state,
      dispatch: (action: Parameters<typeof after>[0]) => later(after(action)),
      dispatchSync: (action: Parameters<typeof after>[0]) =>
        setState(after(action)),
    } as unknown as Parameters<typeof useFollowPage>[0]['container'],
  }
}

/** The router's state on a tab, with the title `over` it. */
function routerAt(at: string, over?: string) {
  const tabs = { type: 'tab', key: 'tabs', index: 0, routes: [{ name: at }] }
  const pages = [
    { name: '(raiz)', state: tabs },
    ...(over ? [{ name: 'filme/[id]', state: undefined }] : []),
  ]
  const shell = {
    type: 'stack',
    key: 'pages',
    index: pages.length - 1,
    routes: pages,
  }
  const routes = [{ name: '(abas)', state: shell }]
  return { type: 'stack', key: 'outer', index: 0, routes, at, over }
}

const tabOf = (state: ReturnType<typeof routerAt>) => {
  const tabs = state.routes[0]!.state.routes[0]!.state!
  return tabs.routes[tabs.index]!.name
}

const NAMES: Readonly<Record<string, string>> = {
  '/': 'Início',
  '/amigos': 'Amigos',
  '/filme/tt1': 'Título',
}

function Following({ television = false }) {
  const [asked, ask] = useState('/')
  const { pathname, router, container } = useQueuedRouter()
  const seen = useArrived(asked, Object.is, asked, pathname, television)
  useFollowPage({
    path: asked,
    pathname,
    router,
    container,
    television,
    navigating: false,
  })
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
      <Text testID="asked" className="text-body text-fg">
        {NAMES[asked]}
      </Text>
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

/** What is drawn from the tap on a title to its page: the page asked for and
 * the one the router has. */
const opensTitle = (television: boolean, expected: string) => ({
  ...(television ? tv : phone),
  render: () => <Following television={television} />,
  play: async ({ canvas, userEvent }: Play) => {
    const read = (id: string) =>
      document.querySelector(`[data-testid=${id}]`)?.textContent
    const button = await canvas.findByLabelText('Ir para Título')
    const drawn: string[] = []
    const observer = new MutationObserver(() =>
      drawn.push(`${read('asked')} > ${read('page')}`),
    )
    observer.observe(document.body, { subtree: true, characterData: true })
    await userEvent.click(button)
    for (let i = 0; i < 50 && read('page') !== 'Título'; i++)
      await new Promise(requestAnimationFrame)
    observer.disconnect()
    if (drawn.join(', ') !== expected) throw Error(`Drawn: ${drawn.join(', ')}`)
  },
})

/** The title is there in the drawing that asks for it (#4871): through the
 * router's queue, the page she was leaving was drawn once more first. */
export const TitleInOneDrawing = opensTitle(false, 'Título > Título')
/** The TV's router only keeps her path, and goes after the page (#3327). */
export const TVTitleBeforeItsPath = opensTitle(
  true,
  'Título > Início, Título > Título',
)

const TITLE = 'filme/[id]'
const YOU = 'voce/[secao]'

/** A list and the pages a play opens over it, as the stack holds them. */
function Stacked({ over }: { over: readonly string[] }) {
  const [open, setOpen] = useState(0)
  const [sizes, saw] = useState<number[]>([])
  const list = (
    <View
      testID="page-0"
      className="flex-1 bg-canvas"
      onLayout={({ nativeEvent }) =>
        saw((before) => [...before, nativeEvent.layout.height])
      }
    >
      <TextInput aria-label="Buscar" />
      <Text testID="sizes">{sizes.join(' ')}</Text>
      <ScrollView testID="scroll" style={{ flex: 1 }}>
        {Array.from({ length: 40 }, (_, i) => (
          <Text key={i} className="p-4 text-body text-fg">
            Filme {i + 1}
          </Text>
        ))}
      </ScrollView>
    </View>
  )
  return (
    <View className="h-dvh">
      <View style={{ flexDirection: 'row', gap: 16 }}>
        <Step name="Abrir" go={() => setOpen((n) => n + 1)} />
        <Step name="Voltar" go={() => setOpen((n) => n - 1)} />
      </View>
      <View style={{ flex: 1 }}>
        <StackedPages
          pages={[
            { key: 'list', name: '(raiz)', page: list },
            ...over.slice(0, open).map((name, i) => ({
              key: `${i}`,
              name,
              page: (
                <View testID={`page-${i + 1}`} className="flex-1">
                  <Text className="text-body text-fg">{name}</Text>
                </View>
              ),
            })),
          ]}
        />
      </View>
    </View>
  )
}

/** What a page of `Stacked` is: on top, clear with its size, or gone. */
function placeOf(page: number) {
  const box = document.querySelector(`[data-testid=page-${page}]`)!
  if (!box.getBoundingClientRect().height) return 'none'
  return box.checkVisibility({ opacityProperty: true }) ? 'top' : 'clear'
}

const frames = async (count = 5) => {
  for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame)
}

/** Opens each page over the list, then goes back through them all: `places`
 * are those of every page at each step on the way up. */
const stacked = (over: readonly string[], places: readonly string[]) => ({
  ...phone,
  render: () => <Stacked over={over} />,
  play: async ({ canvas, userEvent }: Play) => {
    const press = async (name: string) => {
      await userEvent.click(await canvas.findByLabelText(name))
      await frames()
    }
    const expectPlaces = (count: number) => {
      const seen = Array.from({ length: count + 1 }, (_, i) => placeOf(i))
      if (seen.join(' ') !== places[count])
        throw Error(`${count} over: ${seen.join(' ')}, not ${places[count]}`)
    }
    const scroll = () =>
      document.querySelector<HTMLElement>('[data-testid=scroll]')!
    await canvas.findByLabelText('Abrir')
    await frames()
    scroll().scrollTop = 340
    expectPlaces(0)
    for (let count = 1; count <= over.length; count++) {
      await press('Abrir')
      expectPlaces(count)
    }
    for (let count = over.length - 1; count >= 0; count--) {
      await press('Voltar')
      expectPlaces(count)
    }
    if (scroll().scrollTop !== 340) throw Error('Back moved the list')
  },
})

/** A page under a title keeps its size, so that Back has nothing to lay out
 * (#4871). It is out of sight, of touch and of the screen reader, and lets go
 * of the keyboard. */
export const PageUnderTitleKeepsItsSize = {
  ...phone,
  render: () => <Stacked over={[TITLE]} />,
  play: async ({ canvas }: Play) => {
    const list = () => document.querySelector('[data-testid=page-0]')!
    const scroll = () =>
      document.querySelector<HTMLElement>('[data-testid=scroll]')!
    const sizes = () =>
      document.querySelector('[data-testid=sizes]')!.textContent
    const open = await canvas.findByLabelText('Abrir')
    for (let i = 0; i < 50 && !sizes(); i++) await frames(1)
    const before = sizes()
    if (!before) throw Error('The list never had a size')
    scroll().scrollTop = 340
    const box = scroll().getBoundingClientRect()
    const field = await canvas.findByLabelText('Buscar')
    field.focus()
    open.click()
    await frames()
    if (document.activeElement === field) throw Error('The keyboard stayed')
    if (placeOf(0) !== 'clear') throw Error(`The list is ${placeOf(0)}`)
    if (!list().closest('[aria-hidden=true]'))
      throw Error('A screen reader reaches the page under')
    // The title is empty there: the touch does not go through.
    if (
      list().contains(
        document.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        ),
      )
    )
      throw Error('A touch reaches the page under')
    ;(await canvas.findByLabelText('Voltar')).click()
    await frames()
    if (placeOf(0) !== 'top') throw Error('Back did not show the page')
    if (list().closest('[aria-hidden=true]'))
      throw Error('The page stayed hidden from a screen reader')
    if (sizes() !== before) throw Error(`Laid out again: ${sizes()}`)
    const after = scroll().getBoundingClientRect()
    if (scroll().scrollTop !== 340 || after.top !== box.top)
      throw Error('Back moved the list')
  },
}

/** Under Ajustes, and Reprodução over it, nothing keeps a size. */
export const PagesUnderSettings = stacked(
  [YOU, YOU],
  ['top', 'none top', 'none none top'],
)

/** Of three pages, only the one right under the title keeps its size. */
export const TitleOverTwoPages = stacked(
  ['nome/[id]', TITLE],
  ['top', 'none top', 'none clear top'],
)

/** A page over a title does not lay out again what the title covers. */
export const PageOverTitle = stacked(
  [TITLE, 'nome/[id]'],
  ['top', 'clear top', 'clear none top'],
)
