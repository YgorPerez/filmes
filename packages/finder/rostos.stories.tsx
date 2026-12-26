import { useEffect, useState, type ComponentProps } from 'react'
import { BackHandler, View } from 'react-native'
import { AccountFaces } from './account-faces'
import type { Profile } from './client'
import type { ProfileMenuRow } from './profile-menu'
import { PROFILE_MENU } from './profile-menu-words'
import { pinWaitWords } from './pin-wait'
import type { ProfileMenuSource } from './profile-menu-view'
import { Button } from './ui/button'
import { HOUSEHOLD, householdOf, LONG_NAMES } from './story-household'
import {
  find,
  onTv,
  pinnedLogo,
  press as pressOn,
  settles,
  type Play,
} from './story-press'
import { hardwareBack } from './story-react-native'
import { deviceDestinations } from './navigation'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { ScreenFrame, TvMenu } from './story-screen'
import { ACCOUNT, ORIGIN } from './story-you'
import { Text } from './ui/text'
import { YouFaces } from './you-faces'

// Who is watching, at the top of the phone's Você (#3686): the faces of the
// Casa on one line, the PIN typed in a sheet over the page, and what it offers
// with no one to change to. On the TV the face is first in the menu, and the
// same faces open in a panel over the page (#3673). In both, the page says
// whose profile is open.

export default {
  title: 'Screens/Rostos',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const [ANA, IARA, TEO] = HOUSEHOLD as [Profile, Profile, Profile]
const PIN = '1234'

type Casa = {
  profiles?: Profile[]
  start?: Profile[]
  /** The server never answers a PIN. */
  slow?: boolean
  /** The seconds she waits after a wrong PIN (#3675). */
  wait?: number
}

/** Who is watching, what the menu does and what the page says of it. */
function useCasa({ profiles = HOUSEHOLD, start = [ANA], slow, wait }: Casa) {
  const [viewers, setViewers] = useState(start)
  const [went, go] = useState('Início')
  // The page's own Back, as the app's (`use-app.ts`).
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      go('Início, de volta')
      return true
    })
    return () => listener.remove()
  }, [])
  const row = (id: ProfileMenuRow) => ({ [id]: () => go(id) })
  const menu: ProfileMenuSource = {
    profiles: () => profiles,
    viewers,
    casa: true,
    unlock: async (_, pin) => {
      if (slow) await new Promise(() => undefined)
      if (pin === PIN) return
      throw wait
        ? Object.assign(new Error(String(wait)), { code: 'wait' })
        : new Error('Wrong PIN')
    },
    everyone: () => go('todos os perfis'),
    change: (person) => setViewers(profiles.filter((p) => p.person === person)),
    rows: {
      ...row('group'),
      ...row('add'),
    },
  }
  return {
    menu,
    go,
    page: `${went} de ${viewers.map((p) => p.name).join(', ')}`,
  }
}

function You(look: Casa) {
  const { menu, go, page } = useCasa(look)
  return (
    <ScreenFrame television={false} tab="you" menu={menu}>
      <YouFaces {...menu} origin={ORIGIN} edit={() => go('Editar perfil')} />
      <Text testID="page" className="text-title-m">
        {page}
      </Text>
    </ScreenFrame>
  )
}

const story = (
  look: Casa,
  play?: (press: ReturnType<typeof pressOn>, play: Play) => Promise<void>,
) => ({
  ...phone,
  render: () => <You {...look} />,
  play: async (room: Play) => {
    await find('[role=heading]', 'Quem está assistindo')
    await play?.(pressOn(room.userEvent), room)
  },
})

const faceOf = ({ start = [ANA] }: Casa) => {
  const names = start.map(({ name }) => name)
  const all =
    names.length < 2
      ? names.join()
      : names.slice(0, -1).join(', ') + ' e ' + names.at(-1)
  return `Perfil de ${all}, trocar perfil`
}

const sheet = () => document.querySelector('[role="dialog"]')
const says = (words: string) => {
  if (!sheet()?.textContent?.includes(words))
    throw new Error(`No "${words}" in: ${sheet()?.textContent}`)
}
const pageSays = (words: string) => {
  const page = document.querySelector('[data-testid="page"]')?.textContent
  if (page !== words) throw new Error(`The page is ${page}`)
}
const offers = (label: string) => find('[role=button]', label)
const closed = () => {
  if (sheet()) throw new Error('The menu is open: ' + sheet()!.textContent)
}

/** The sheet's window is wholly in. react-native-web calls the window a dialog,
 * around the sheet's own, from the end of its fade in to the end of its fade
 * out. From here on `closed` waits for the window to be gone, and with it the
 * sheet's Back listener, which Android takes out as soon as the sheet closes. */
const opened = () => {
  if (!document.querySelector('[role="dialog"] [role="dialog"]'))
    throw new Error('The sheet is not wholly open')
}

const faceNames = () =>
  [...document.querySelectorAll('[data-testid="faces"] [role="button"]')].map(
    (face) => face.getAttribute('aria-label'),
  )

/** The ring of who is watching: 3px, transparent on everyone else. */
const ringed = (piece: Element) => {
  const { borderTopWidth, borderTopColor } = getComputedStyle(piece)
  return borderTopWidth === '3px' && borderTopColor !== 'rgba(0, 0, 0, 0)'
}

/** The faces with the mark of who is watching. */
const inUse = () =>
  [...document.querySelectorAll('[data-testid="faces"] [role="button"]')]
    .filter((face) => [...face.querySelectorAll('*')].some(ringed))
    .map((face) => face.getAttribute('aria-label'))
const marked = (...names: string[]) => {
  if (inUse().join() !== names.join()) throw new Error('In use: ' + inUse())
}

/** One line, however many: the rest is to the side, and the page is as wide
 * as the screen. */
const onOneLine = (count: number) => {
  const line = document.querySelector('[data-testid="faces"]')!
  const faces = [...line.querySelectorAll('[role="button"]')]
  const tops = new Set(faces.map((face) => face.getBoundingClientRect().top))
  if (faces.length !== count || tops.size !== 1)
    throw new Error(`${faces.length} faces on ${tops.size} lines`)
  const { left, right } = line.getBoundingClientRect()
  if (left > 1 || right < innerWidth - 1)
    throw new Error(`The line goes from ${left} to ${right}`)
  if (document.documentElement.scrollWidth > innerWidth)
    throw new Error('The page scrolls sideways')
}

/** The faces of the tab Você. */
const onTheTab = (initials: string) => {
  const tab = document.querySelector(
    '[data-testid="menu/you"] [data-testid="face"]',
  )
  if (tab?.textContent !== initials)
    throw new Error('Você has ' + tab?.textContent)
}

export const Several = story({}, async () => {
  if (faceNames()[0] !== 'Ana') throw new Error('Faces: ' + faceNames())
  onOneLine(4)
  marked('Ana')
  onTheTab('A')
  await offers('Assistir em grupo')
  if (document.querySelector('[aria-label^="Finder"]'))
    throw new Error('A header is over the page')
})
export const LargeText = {
  ...story({ profiles: LONG_NAMES }),
  decorators: [framedLargeText],
}
export const Seven = story({ profiles: householdOf(7) }, async () =>
  onOneLine(7),
)

/** The last of seven is on the screen when she is the one watching. */
export const LastOfSeven = story(
  { profiles: householdOf(7), start: householdOf(7).slice(5, 6) },
  () =>
    settles(() => {
      marked('Lia')
      const face = document.querySelector('[aria-label="Lia"]')!
      const { left, right } = face.getBoundingClientRect()
      if (left < 0 || right > innerWidth)
        throw new Error(`She goes from ${left} to ${right}`)
    }),
)

/** One tap: the profile changes. */
export const Change = story({}, async (press) => {
  await press('Iara')
  await settles(() => pageSays('Início de Iara'))
  marked('Iara')
  onTheTab('I')
})

/** The one in use changes nothing. */
export const InUse = story({}, async (press) => {
  await press('Ana')
  await settles(() => pageSays('Início de Ana'))
})

export const Edit = story({}, async (press) => {
  await press('Editar perfil')
  await settles(() => pageSays('Editar perfil de Ana'))
})

export const Group = story({ start: [ANA, IARA] }, async () => {
  marked('Ana', 'Iara')
  onTheTab('AI')
})

/** From the group, a tap on one goes on alone. */
export const GroupToAlone = story({ start: [ANA, IARA] }, async (press) => {
  await press('Iara')
  await settles(() => pageSays('Início de Iara'))
})

export const ToGroup = story({}, async (press) => {
  await press('Assistir em grupo')
  await settles(() => pageSays('group de Ana'))
})

export const Alone = story({ profiles: householdOf(1) }, async () => {
  await offers(
    'Adicionar alguém à Casa, Cada pessoa assiste com o próprio perfil',
  )
})

/** Who signed in, in no Casa (#3671): Sua Conta has her face, and no brand. */
const signedIn = (view?: ComponentProps<typeof AccountFaces>['view']) => ({
  ...phone,
  render: () => (
    <ScreenFrame television={false} brand={false}>
      <AccountFaces account={ACCOUNT} view={view} connect={() => undefined} />
    </ScreenFrame>
  ),
  play: async () => {
    await find('[role=heading]', view ? 'Quem está assistindo' : 'Sua Conta')
    await offers('Criar uma Casa, No navegador, já com a sua Conta')
    await offers(
      'Conectar este celular a uma Casa, Para assistir com o seu perfil',
    )
    const faces = faceNames().join()
    if (faces !== (view ? 'Ana' : '')) throw new Error('Faces: ' + faces)
  },
})

export const NoCasa = signedIn({
  profile: { handle: ANA.person, name: ANA.name },
})

/** Her profile did not come: what she may do is there anyway. */
export const NoCasaUnread = signedIn()

const TEO_LABEL = 'Teo, protegido por PIN'

export const Pin = story({}, async (press) => {
  await press(TEO_LABEL)
  await settles(() => says('PIN de Teo'))
})

type Typing = Play & {
  userEvent: { type: (element: Element, text: string) => Promise<void> }
}

const type = async (room: Play, pin: string) => {
  const field = document.querySelector('[role="dialog"] input')
  if (!field) throw new Error('No field for the PIN')
  await (room as Typing).userEvent.type(field, pin)
}

/** It says so, and the page and the profile are as they were. */
export const WrongPin = story({}, async (press, room) => {
  await press(TEO_LABEL)
  await type(room, '9999')
  await press('Desbloquear')
  await settles(() => says('Confira o PIN'))
  pageSays('Início de Ana')
})

const LONG_WAIT = pinWaitWords(3601)
/** The longest wait (#3675), whole, with the way out still on the screen. */
const saysTheWait = () => {
  says(LONG_WAIT)
  const alert = sheet()!.querySelector('[role="alert"]')!
  if (alert.scrollWidth > alert.clientWidth) throw new Error('The wait is cut')
  const out = [...sheet()!.querySelectorAll('[role="button"]')].at(-1)!
  const { bottom } = out.getBoundingClientRect()
  if (bottom > innerHeight)
    throw new Error(`The way out ends at ${bottom} of ${innerHeight}`)
}
export const PinWait = story({ wait: 3601 }, async (press, room) => {
  await press(TEO_LABEL)
  await type(room, '9999')
  await press('Desbloquear')
  await settles(saysTheWait)
  pageSays('Início de Ana')
})

export const RightPin = story({}, async (press, room) => {
  await press(TEO_LABEL)
  await type(room, PIN)
  await press('Desbloquear')
  await settles(closed)
  pageSays(`Início de ${TEO.name}`)
})

/** The server is checking it: the button says so, and her PIN stays. */
const checksPin = async (press: ReturnType<typeof pressOn>) => {
  const label = PROFILE_MENU.opening
  const button = () => sheet()?.querySelector(`[aria-label="${label}"]`)
  await settles(() => {
    // A block in the place of its words.
    if (!button() || button()!.textContent)
      throw new Error('Nothing says that it is working')
  })
  await press(label)
  says('Cancelar')
}
export const PinOnItsWay = story({ slow: true }, async (press, room) => {
  await press(TEO_LABEL)
  await type(room, PIN)
  await press('Desbloquear')
  await checksPin(press)
  const field = sheet()!.querySelector('input')
  if (field?.value !== PIN) throw new Error('The PIN is gone')
})

/** Her PIN may be gone since the app read the profiles: after one that opens
 * nobody, the way to the picker, which reads them again (#3671). */
export const PinGone = story({}, async (press, room) => {
  await press(TEO_LABEL)
  await settles(() => says('PIN de Teo'))
  if (sheet()!.textContent!.includes('Ver todos os perfis'))
    throw new Error('The picker is offered before any PIN')
  await type(room, '9999')
  await press('Desbloquear')
  await press('Ver todos os perfis')
  await settles(closed)
  pageSays('todos os perfis de Ana')
})

/** Each Back of the device takes one step: the PIN, and only then the page,
 * which is as it was. */
export const BackSteps = story({}, async (press) => {
  await press(TEO_LABEL)
  await settles(() => says('PIN de Teo'))
  await settles(opened)
  hardwareBack()
  await settles(closed)
  pageSays('Início de Ana')
  hardwareBack()
  await settles(() => pageSays('Início, de volta de Ana'))
})

/** The TV: the face first in the menu, over a page that says whose it is. */
function Television(look: Casa) {
  const { menu, page } = useCasa(look)
  return (
    <ScreenFrame television tab="explore" menu={menu}>
      <Text testID="page" className="text-title-m">
        {page}
      </Text>
      <Button focusable>
        <Text>Um título</Text>
      </Button>
    </ScreenFrame>
  )
}

const railFace = () =>
  document.querySelector<HTMLElement>('[data-testid="menu/face"]')!

/** OK on the face, with the remote on it. */
const tvStory = (
  look: Casa,
  play?: (press: ReturnType<typeof pressOn>, play: Play) => Promise<void>,
) => ({
  ...tv,
  render: () => <Television {...look} />,
  play: (room: Play) =>
    onTv(async () => {
      const press = pressOn(room.userEvent)
      railFace().focus()
      await press(faceOf(look))
      await settles(() => {
        if (!sheet()) throw new Error('No panel')
      })
      await play?.(press, room)
    }),
})

/** The panel has the focus from the start, on that face. */
const startsOn = (name: string) => {
  const on = document.activeElement
  const label = on?.getAttribute('aria-label')
  if (!sheet()?.contains(on) || label !== name)
    throw new Error('The panel starts on ' + label)
}
const remoteOnFace = () => {
  closed()
  const on = document.activeElement
  if (on !== railFace())
    throw new Error('The remote is on ' + on?.outerHTML.slice(0, 200))
}

/** The panel opens on whoever is watching, and Back gives the remote back to
 * the face, with the page as it was. */
export const TVSeveral = tvStory({}, async () => {
  says('Ana está assistindo')
  says('Assistir em grupo')
  await settles(() => startsOn('Ana'))
})
export const TVBack = tvStory({}, async () => {
  hardwareBack()
  await settles(remoteOnFace)
  pageSays('Início de Ana')
})
export const TVChange = tvStory({}, async (press) => {
  await press('Iara')
  await settles(remoteOnFace)
  pageSays('Início de Iara')
  await find('[role=button]', 'Perfil de Iara, trocar perfil')
})
export const TVInUse = tvStory({}, async (press) => {
  await press('Ana')
  await settles(remoteOnFace)
  pageSays('Início de Ana')
})

/** On whoever is watching, wherever her face stands. */
export const TVSecond = tvStory({ start: [IARA] }, async () =>
  settles(() => startsOn('Iara')),
)
export const TVGroup = tvStory({ start: [ANA, IARA, TEO] }, async () => {
  says('Ana, Iara e Teo estão assistindo')
  await settles(() => startsOn('Ana'))
})
export const TVAlone = tvStory({ profiles: householdOf(1) }, async () =>
  says('Adicionar alguém à Casa'),
)
export const TVSeven = tvStory({ profiles: householdOf(7) })

/** The PIN before its keyboard opens, by the name that tells the phone used as
 * a remote to ask a secret of numbers (`TvRemote.kt`). */
const pinField = () =>
  sheet()?.querySelector<HTMLElement>(
    '[data-testid="field/secret-numeric/PIN de 4 dígitos"]',
  )

const remoteOnPin = () => {
  if (!pinField() || document.activeElement !== pinField())
    throw new Error('The remote is not on the PIN')
}

async function typeOnTv(
  press: ReturnType<typeof pressOn>,
  room: Play,
  pin: string,
) {
  await settles(remoteOnPin)
  await room.userEvent.click(pinField()!)
  await settles(() => {
    if (!sheet()?.querySelector('input')) throw new Error('No keyboard')
  })
  await type(room, pin)
  await press('Desbloquear')
}

/** It says so, with the remote back on the field, and the page and the profile
 * are as they were. */
export const TVWrongPin = tvStory({}, async (press, room) => {
  await press(TEO_LABEL)
  await typeOnTv(press, room, '9999')
  await settles(() => says('Confira o PIN'))
  await settles(remoteOnPin)
  pageSays('Início de Ana')
})
/** The remote stays on the button meanwhile. */
export const TVPinWait = tvStory({ wait: 3601 }, async (press, room) => {
  await press(TEO_LABEL)
  await typeOnTv(press, room, '9999')
  await settles(saysTheWait)
  await settles(remoteOnPin)
  pageSays('Início de Ana')
})

export const TVPinOnItsWay = tvStory({ slow: true }, async (press, room) => {
  await press(TEO_LABEL)
  await typeOnTv(press, room, PIN)
  await checksPin(press)
  if (
    document.activeElement?.getAttribute('aria-label') !== PROFILE_MENU.opening
  )
    throw new Error('The remote left the button')
})
export const TVRightPin = tvStory({}, async (press, room) => {
  await press(TEO_LABEL)
  await typeOnTv(press, room, PIN)
  await settles(remoteOnFace)
  pageSays(`Início de ${TEO.name}`)
})
export const TVPinGone = tvStory({}, async (press, room) => {
  await press(TEO_LABEL)
  await typeOnTv(press, room, '9999')
  await press('Ver todos os perfis')
  await settles(closed)
  pageSays('todos os perfis de Ana')
})
/** Back goes to the faces, and then to the face in the menu. */
export const TVBackSteps = tvStory({}, async (press) => {
  await press(TEO_LABEL)
  await settles(() => says('PIN de Teo'))
  hardwareBack()
  await settles(() => says('Ana está assistindo'))
  await settles(() => startsOn('Ana'))
  hardwareBack()
  await settles(remoteOnFace)
  pageSays('Início de Ana')
})

/** The closed menu with a group: up to three faces, none cut. */
export const TVGroupClosed = {
  ...tv,
  render: () => <Television start={[ANA, IARA, TEO]} />,
  play: async () => {
    await find('[role=button]', 'Perfil de Ana, Iara e Teo, trocar perfil')
    const menu = document.querySelector('[data-testid="menu"]')!
    const faces = [...railFace().firstElementChild!.children]
    if (faces.length !== 3) throw new Error(faces.length + ' faces')
    const { right } = menu.getBoundingClientRect()
    for (const face of faces) {
      const box = face.getBoundingClientRect()
      if (box.left < 0 || box.right > right)
        throw new Error(`A face goes from ${box.left} to ${box.right}`)
    }
  },
}

/** Room for one item more than today: under the logo, inside the safe area. */
export const TVSevenItems = {
  ...tv,
  render: () => (
    <View className="flex-1">
      <TvMenu
        current="today"
        items={[
          ...deviceDestinations(true),
          { id: 'one-more', label: 'Mais um', icon: 'film' },
        ].map(({ id, label, icon }) => ({
          id,
          name: label,
          icon: id === 'one-more' ? 'lists' : icon,
          go: () => undefined,
        }))}
      />
    </View>
  ),
  play: async () => {
    railFace().focus()
    await find('[role=tab]', 'Mais um')
    const items = [
      ...document.querySelectorAll<HTMLElement>('[data-testid^="menu/"]'),
    ].map((item) => item.getBoundingClientRect())
    if (items.length !== 7) throw new Error(items.length + ' items')
    const { bottom } = pinnedLogo()
    const gap = items[0]!.top - bottom
    if (gap < 20) throw new Error(`The logo is ${gap} over the face`)
    if (items.at(-1)!.bottom > innerHeight - 27)
      throw new Error('The last item is out of the safe area')
    for (const [i, box] of items.entries())
      if (i && box.top < items[i - 1]!.bottom)
        throw new Error('Two items stand one over the other')
  },
}
