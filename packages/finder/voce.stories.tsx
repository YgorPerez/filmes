import { useEffect, useState, useSyncExternalStore } from 'react'
import { Text, View } from 'react-native'
import { UpdateNotice } from './about-parts'
import { Choice, label, ProfileAvatar } from './access'
import { SettingsPage, YouMenuPage } from './settings-screens'
import { menuOver } from './story-menu'
import { ANAS, ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { press as pressOn, type Play } from './story-press'
import { ANA, ORIGIN } from './story-you'
import type { ToWatchCard, ToWatchView } from './to-watch'
import { ToWatchRow } from './to-watch-row'
import { TO_WATCH } from './to-watch-words'
import { FILMS } from './story-films'
import { waitingCount, waitingNotices } from './waiting-notices'
import { YouFaces } from './you-faces'
import type { YouNoticesProps } from './you-notices'

// Você on the phone and the TV (#2723, #2972): the menu her tab opens, with
// the faces of the Casa on the phone (#3686) and hers on the TV, which opens
// her Perfil, the site's rows and the ways out of the profile; then Ajustes. While an update waits, its notice stands over the
// rows (#2945). On the TV, what waits for her stands over everything (#3425).

export default {
  title: 'Screens/Voce',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const choice = (text: string) => (
  <View className="flex-1">
    <Choice onPress={press}>
      <Text className={label}>{text}</Text>
    </Choice>
  </View>
)

/** The phone's first posters of Para ver (#3684). */
const TO_SEE: ToWatchView = {
  films: [...(FILMS as readonly ToWatchCard[])],
  total: FILMS.length,
  next: null,
}

function Voce({
  television,
  updateReady = false,
  waiting,
  toWatch = TO_SEE,
}: {
  television: boolean
  updateReady?: boolean
  toWatch?: ToWatchView | 'busy' | 'failed'
  waiting?: YouNoticesProps
}) {
  return (
    <ScreenFrame
      television={television}
      tab="you"
      waits={!!waiting && waitingCount(waiting.shown) > 0}
    >
      <YouMenuPage
        faces={
          !television && <YouFaces {...ANAS} origin={ORIGIN} edit={press} />
        }
        name={ANA.name}
        avatar={<ProfileAvatar profile={ANA} size={56} origin={ORIGIN} />}
        back={television ? press : undefined}
        version="1.2.0"
        waiting={waiting}
        lead={
          !television && <ToWatchRow view={toWatch} all={press} press={press} />
        }
        notice={updateReady && <UpdateNotice update={press} />}
        rows={{
          ...(television && { profile: press }),
          preview: press,
          taste: press,
          history: press,
          lists: press,
          stats: press,
          household: press,
          ...(television ? { connect: press } : { scan: press, remote: press }),
          downloads: press,
          settings: press,
          about: press,
          report: press,
        }}
      >
        {!television && choice('Sair do perfil')}
      </YouMenuPage>
    </ScreenFrame>
  )
}

type Room = { canvasElement: HTMLElement }

/** What the page offers, from the top; the tabs are after it. */
const inOrder = (room: HTMLElement, order: string[]) => {
  const rows = pressable(room)
  let at = -1
  for (const name of order) {
    at = rows.findIndex((row, i) => i > at && row.startsWith(name))
    if (at < 0) throw new Error(`No ${name} there: ` + rows.join(', '))
  }
}

const PHONE_ROWS = [
  'Diário',
  'Listas',
  'Downloads',
  'Estatísticas',
  'Meu gosto',
  'Casa',
  'Ler QR',
  'Controlar TV',
  'Ajustes',
  'Seu Perfil',
  'Sobre o Finder',
  'Relatar problema',
  'Sair do perfil',
]

export const Phone = {
  ...phone,
  render: () => <Voce television={false} />,
  play: ({ canvasElement }: Room) =>
    inOrder(canvasElement, [
      'Editar perfil',
      'Ana',
      'Iara',
      'Assistir em grupo',
      TO_WATCH.allLabel,
      FILMS[0]!.title!,
      ...PHONE_ROWS,
    ]),
}

export const PhoneToWatchOnItsWay = {
  ...phone,
  render: () => <Voce television={false} toWatch="busy" />,
}

/** With no title, the row says how one gets there. */
export const PhoneNothingToWatch = {
  ...phone,
  render: () => (
    <Voce television={false} toWatch={{ films: [], total: 0, next: null }} />
  ),
  play: ({ canvasElement }: Room) => {
    if (!canvasElement.textContent?.includes(TO_WATCH.empty.body))
      throw new Error('The empty row says nothing')
  },
}

/** Not read: the way to the page stays, and the rest of Você too. */
export const PhoneToWatchFailed = {
  ...phone,
  render: () => <Voce television={false} toWatch="failed" />,
  play: ({ canvasElement }: Room) =>
    inOrder(canvasElement, [TO_WATCH.allLabel, ...PHONE_ROWS]),
}

/** The notice stands after the faces and before the rows. */
export const PhoneUpdateReady = {
  ...phone,
  render: () => <Voce television={false} updateReady />,
  play: ({ canvasElement }: Room) =>
    inOrder(canvasElement, [
      'Assistir em grupo',
      'Atualizar',
      TO_WATCH.allLabel,
      ...PHONE_ROWS,
    ]),
}

const pressable = (room: HTMLElement) =>
  [...room.querySelectorAll('[role="button"], button')].map(
    (row) => row.getAttribute('aria-label') ?? row.textContent ?? '',
  )

/** Conectar celular (#3035) and Relatar problema (#2931) left the TV's menu
 * (#3424): their rows are here. */
export const TV = {
  ...tv,
  render: () => <Voce television />,
  play: ({ canvasElement }: Room) => {
    const rows = pressable(canvasElement)
    const casa = rows.findIndex((row) => row.startsWith('Casa'))
    if (!rows[casa + 1]?.startsWith('Conectar celular'))
      throw new Error('No Conectar celular after Casa: ' + rows.join(', '))
    if (!rows.some((row) => row.startsWith('Relatar problema')))
      throw new Error('No Relatar problema: ' + rows.join(', '))
  },
}

const PENDING_RATINGS = [
  { id: 'a', title: 'O Farol de Areia', day: '20/11', mine: 9, current: 6 },
  { id: 'b', title: 'Cais 2', day: '19/11', mine: 1, current: 0 },
]

/** The site and the device, with a strip never seen and two Notas. */
function casa() {
  let notice = 'new'
  let choices = PENDING_RATINGS
  return async (action: string, body: Record<string, unknown>) => {
    if (action === 'relatorios') {
      if (typeof body['notice'] === 'string') notice = body['notice']
      return { reports: { automatic: true, notice } }
    }
    choices = choices.filter(({ id }) => id !== body['id'])
    return { choices }
  }
}

/** Você as the app keeps what waits there. */
function Waiting({ locked = false }: { locked?: boolean }) {
  const [notices] = useState(() => waitingNotices(casa()))
  const shown = useSyncExternalStore(notices.listen, notices.now)
  const [closed, open] = useState(locked)
  // The app has read them by the time she comes here.
  const [known, know] = useState(false)
  useEffect(() => {
    notices.follow({
      person: ANA.person,
      alone: true,
      choose: async () => undefined,
    })
    void notices.read().then(() => know(true))
  }, [notices])
  if (!known) return null
  return (
    <Voce
      television
      waiting={{
        shown,
        notices,
        see: press,
        unlock: closed ? () => open(false) : undefined,
      }}
    />
  )
}

const markOf = (room: HTMLElement) =>
  room.querySelector('[data-testid="menu/you"]')?.getAttribute('aria-label')

async function until(what: string, found: () => boolean) {
  for (const start = performance.now(); !found();)
    if (performance.now() - start > 5000) throw new Error('No ' + what)
    else await new Promise(requestAnimationFrame)
}

/** Above every row, under her name. */
export const TVWaiting = {
  ...tv,
  render: () => <Waiting />,
  play: async ({ canvasElement }: Room) => {
    await until('Nota', () => !!canvasElement.textContent?.includes('Cais 2'))
    const rows = pressable(canvasElement).filter((row) => row)
    const at = (name: string) => rows.findIndex((row) => row.startsWith(name))
    const order = [
      'Ana, seu Perfil',
      'Entendi',
      'Manter a nota',
      'Editar perfil',
    ]
    const places = order.map(at)
    if (places.some((place, i) => place < 0 || place < (places[i - 1] ?? 0)))
      throw new Error('Você has ' + rows.join(', '))
    if (markOf(canvasElement) !== 'Você, com algo esperando')
      throw new Error('No mark: ' + markOf(canvasElement))
  },
}

/** Each one settled gives the remote to the next, and the last one to the
 * row Você starts on; the mark goes with it. */
export const TVSettled = {
  ...tv,
  render: () => <Waiting />,
  play: async ({ canvasElement, userEvent }: Room & Play) => {
    // The TV's own way to move the remote, which a browser does not have.
    const views = HTMLElement.prototype as { requestTVFocus?: () => void }
    views.requestTVFocus = function (this: HTMLElement) {
      this.focus()
    }
    try {
      const click = pressOn(userEvent)
      const stands = (name: string) => () => {
        const on = document.activeElement
        return (on?.getAttribute('aria-label') ?? on?.textContent) === name
      }
      await click('Entendi')
      const saved = 'Manter a nota salva · 3 de 5 estrelas'
      await until('focus on the first Nota', stands(saved))
      await click(saved)
      await until('focus on the next Nota', stands('Manter sem nota'))
      if (markOf(canvasElement) !== 'Você, com algo esperando')
        throw new Error('The mark went before the last one')
      await click('Usar a deste aparelho · 0,5 de 5 estrelas')
      await until('focus on the first row', stands('Editar perfil'))
      if (markOf(canvasElement) !== 'Você')
        throw new Error('The mark stays: ' + markOf(canvasElement))
    } finally {
      delete views.requestTVFocus
    }
  },
}

/** Her profile has a PIN, which Você asks for before it shows them. */
export const TVWaitingLocked = {
  ...tv,
  render: () => <Waiting locked />,
  play: async ({ canvasElement, userEvent }: Room & Play) => {
    await until('way to the PIN', () =>
      pressable(canvasElement).includes('Digitar PIN'),
    )
    if (canvasElement.textContent?.includes('Cais 2'))
      throw new Error('A locked profile shows its Notas')
    await pressOn(userEvent)('Digitar PIN')
    await until('Nota', () => !!canvasElement.textContent?.includes('Cais 2'))
  },
}

function Ajustes({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you">
      <SettingsPage
        back={press}
        rows={{
          playback: press,
          device: press,
          reports: press,
          account: press,
          services: press,
          ...(television && { import: press, site: press }),
        }}
      />
    </ScreenFrame>
  )
}

export const PhoneSettings = {
  ...phone,
  render: () => <Ajustes television={false} />,
}

/** The site's pages by QR, "No celular" until #3424, are not taken for
 * Conectar celular. */
export const TVSettings = {
  ...tv,
  render: () => <Ajustes television />,
  play: ({ canvasElement }: Room) => {
    const rows = pressable(canvasElement)
    if (!rows.some((row) => row.startsWith('Conta')))
      throw new Error('No account settings')
    if (!rows.some((row) => row.startsWith('Site no celular')))
      throw new Error('No Site no celular: ' + rows.join(', '))
    if (rows.some((row) => row.startsWith('Editar perfil')))
      throw new Error('Editar perfil is a row of Você: ' + rows.join(', '))
  },
}

export const TVMenuOver = {
  ...tv,
  render: () => <Voce television />,
  play: menuOver('Você'),
}
