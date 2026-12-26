import { useEffect, useState } from 'react'
import { BackHandler, View } from 'react-native'
import { PhoneHeader } from './phone-header'
import type { Profile } from './client'
import type { ProfileMenuRow } from './profile-menu'
import { HOUSEHOLD, householdOf, LONG_NAMES } from './story-household'
import { find, press as pressOn, settles, type Play } from './story-press'
import { hardwareBack } from './story-react-native'
import { framed, framedLargeText, phone } from './story-rooms'
import { ORIGIN } from './story-you'
import { Text } from './ui/text'
import { useViewport } from './viewport-root'

// The face in the phone's header and its menu (#3672): the faces of the Casa
// over the page, the PIN typed there, and what it offers with no one to change
// to. The page behind says whose profile is open.

export default {
  title: 'Screens/Rostos',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const [ANA, IARA, TEO] = HOUSEHOLD as [Profile, Profile, Profile]
const PIN = '1234'

function Header({
  profiles = HOUSEHOLD,
  start = [ANA],
  casa = true,
}: {
  profiles?: Profile[]
  start?: Profile[]
  casa?: boolean
}) {
  const [viewers, setViewers] = useState(start)
  const [went, go] = useState('Início')
  const { height } = useViewport()
  // The page's own Back, as the app's (`use-app.ts`).
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      go('Início, de volta')
      return true
    })
    return () => listener.remove()
  }, [])
  const row = (id: ProfileMenuRow) => ({ [id]: () => go(id) })
  return (
    <View className="bg-canvas" style={{ height }}>
      <PhoneHeader
        onHome={() => undefined}
        origin={ORIGIN}
        viewers={viewers}
        menu={{
          profiles: () => profiles,
          viewers,
          casa,
          unlock: async (_, pin) => {
            if (pin !== PIN) throw new Error('Wrong PIN')
          },
          change: (person) =>
            setViewers(profiles.filter((p) => p.person === person)),
          rows: {
            ...row('group'),
            ...row('add'),
            ...row('create'),
            ...row('connect'),
          },
        }}
      />
      <Text testID="page" className="px-gutter pt-4 text-title-m">
        {went + ' de ' + viewers.map(({ name }) => name).join(', ')}
      </Text>
    </View>
  )
}

type Look = Parameters<typeof Header>[0]

const story = (
  look: Look,
  play?: (press: ReturnType<typeof pressOn>, play: Play) => Promise<void>,
) => ({
  ...phone,
  render: () => <Header {...look} />,
  play: async (room: Play) => {
    const press = pressOn(room.userEvent)
    await press(faceOf(look))
    await play?.(press, room)
  },
})

const faceOf = ({ start = [ANA] }: Look) => {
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
const closed = () => {
  if (sheet()) throw new Error('The menu is open: ' + sheet()!.textContent)
}

/** The face stands at the page's margin, in a target of 48. */
const atTheMargin = () => {
  const button = document.querySelector('[data-testid="face"]')!
  const { width, height, right } = button.getBoundingClientRect()
  const face = button.firstElementChild!.getBoundingClientRect()
  if (width < 48 || height < 48) throw new Error(`${width} by ${height}`)
  if (Math.abs(innerWidth - face.right - 18) > 2 || right > innerWidth)
    throw new Error(`The face ends at ${face.right} of ${innerWidth}`)
}

export const Several = story({}, async () => {
  says('Ana está assistindo')
  says('Assistir em grupo')
  atTheMargin()
})
export const LargeText = {
  ...story({ profiles: LONG_NAMES }),
  decorators: [framedLargeText],
}
export const Seven = story({ profiles: householdOf(7) })

/** One tap: the profile changes under the header, and the menu is gone. */
export const Change = story({}, async (press) => {
  await press('Iara')
  await settles(closed)
  pageSays('Início de Iara')
  await find('[role=button]', 'Perfil de Iara, trocar perfil')
})

/** The one in use changes nothing. */
export const InUse = story({}, async (press) => {
  await press('Ana')
  await settles(closed)
  pageSays('Início de Ana')
})

export const Group = story({ start: [ANA, IARA] }, async () =>
  says('Ana e Iara estão assistindo'),
)

/** From the group, a tap on one goes on alone. */
export const GroupToAlone = story({ start: [ANA, IARA] }, async (press) => {
  await press('Iara')
  await settles(() => pageSays('Início de Iara'))
})

export const ToGroup = story({}, async (press) => {
  await press('Assistir em grupo')
  await settles(closed)
  pageSays('group de Ana')
})

export const Alone = story({ profiles: householdOf(1) }, async () =>
  says('Adicionar alguém à Casa'),
)

export const NoCasa = story(
  { profiles: householdOf(1), casa: false },
  async () => {
    says('Criar uma Casa')
    says('Conectar este celular a uma Casa')
  },
)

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
  await settles(() => says('Confira o PIN ou tente de novo'))
  pageSays('Início de Ana')
})

export const RightPin = story({}, async (press, room) => {
  await press(TEO_LABEL)
  await type(room, PIN)
  await press('Desbloquear')
  await settles(closed)
  pageSays(`Início de ${TEO.name}`)
})

/** Each Back of the device takes one step: the PIN, then the menu, and only
 * then the page, which is as it was. */
export const BackSteps = story({}, async (press) => {
  await press(TEO_LABEL)
  await settles(() => says('PIN de Teo'))
  hardwareBack()
  await settles(() => says('Ana está assistindo'))
  pageSays('Início de Ana')
  hardwareBack()
  await settles(closed)
  pageSays('Início de Ana')
  hardwareBack()
  await settles(() => pageSays('Início, de volta de Ana'))
})
