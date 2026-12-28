import { useState } from 'react'
import backdrop from '../../frontend/src/ui/fixture-posters/tt9000101-backdrop.svg?url'
import white from '../../frontend/src/ui/fixture-posters/white.svg?url'
import { WatchTogether } from './access'
import type { Profile, TitleBehind } from './client'
import type { LastViewers } from './last-viewers'
import { pageFrame } from './page-frame'
import { ListRow } from './page-parts'
import { ProfilesView } from './profiles-view'
import { HOUSEHOLD, householdOf, LONG_NAMES } from './story-household'
import { FontScale } from './story-react-native'
import { find, onTv, press as pressOn, settles } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { pageRoom } from './viewport'
import { useViewport } from './viewport-root'

// "Quem vai assistir?" on the phone and the TV (#2723, #3312): the page
// `profiles-screen.tsx` draws, for each number of profiles, with one under a
// PIN and one Infantil. Ana watched last, or Ana and Iara together. Outside
// her shell.

export default {
  title: 'Screens/Perfis',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const ALONE: LastViewers = { people: ['ana'], chooser: 'ana' }
const TOGETHER: LastViewers = { people: ['ana', 'iara'], chooser: 'ana' }

const noTitle = async () => null

function Perfis({
  television,
  profiles = HOUSEHOLD,
  last = ALONE,
  target = false,
  unlock = async () => undefined,
  group,
  titleBehind = noTitle,
  saysPrepared = false,
}: {
  television: boolean
  profiles?: Profile[]
  last?: LastViewers
  target?: boolean
  unlock?: () => Promise<void>
  /** She came to put a group together. */
  group?: boolean
  titleBehind?: (person: string) => Promise<TitleBehind | null>
  /** Whose Início it asked to have made ahead, as a row of its own. */
  saysPrepared?: boolean
}) {
  const { width } = useViewport()
  const [frame] = useState(pageFrame)
  const [prepared, setPrepared] = useState<string[]>([])
  return (
    <ScreenFrame television={television} scrolls={false}>
      <ProfilesView
        frame={frame}
        room={pageRoom(width, television, television ? 'wide' : 'compact')}
        unlock={unlock}
        television={television}
        origin="https://finder.temestudo.cloud"
        profiles={profiles}
        last={last}
        group={group}
        titleBehind={television ? titleBehind : undefined}
        choose={press}
        prepare={(viewers) =>
          setPrepared((all) => [...all, viewers.map((v) => v.name).join(' e ')])
        }
        cancelTarget={target ? press : undefined}
        report={press}
      >
        {saysPrepared &&
          prepared.map((names) => (
            <ListRow
              key={names}
              title={'Preparado: ' + names}
              onPress={press}
            />
          ))}
        <ListRow title="Tenho um código de Sessão" onPress={press} />
        <ListRow title="Gerenciar perfis" onPress={press} />
        {!television && <ListRow title="Sua Conta" onPress={press} />}
      </ProfilesView>
    </ScreenFrame>
  )
}

type Look = Omit<Parameters<typeof Perfis>[0], 'television'>

const onPhone = (look: Look = {}) => ({
  ...phone,
  render: () => <Perfis television={false} {...look} />,
})
const onTV = (look: Look = {}) => ({
  ...tv,
  render: () => <Perfis television {...look} />,
})
const largeText = (scale: number, look?: Look) => ({
  ...phone,
  render: () => (
    <FontScale value={scale}>
      <Perfis television={false} {...look} />
    </FontScale>
  ),
})

export const Phone = onPhone()
export const PhoneOne = onPhone({ profiles: householdOf(1) })
export const PhoneTwo = onPhone({ profiles: householdOf(2) })
export const PhoneThree = onPhone({ profiles: householdOf(3) })
export const PhoneFive = onPhone({ profiles: householdOf(5) })
export const PhoneSeven = onPhone({ profiles: householdOf(7) })
export const PhoneLongNames = onPhone({ profiles: LONG_NAMES })
/** The group of last time, back as it was: Continuar is one tap away. */
export const PhoneGroup = onPhone({ last: TOGETHER })
export const PhoneGroupSeven = onPhone({
  profiles: householdOf(7),
  last: { people: ['ana', 'iara', 'teo', 'bia', 'caio'], chooser: 'teo' },
})
export const PhoneTarget = onPhone({ target: true })
export const PhoneLargeText = largeText(1.3)
export const PhoneLargestText = largeText(2, { profiles: LONG_NAMES })
export const PhoneLargestTextGroup = largeText(2, { last: TOGETHER })

type Play = {
  canvas: { findByText: (text: string) => Promise<HTMLElement> }
  userEvent: { click: (element: Element) => Promise<void> }
}

/** Teo's profile is locked: his PIN comes before anything of his. */
const askPin = async ({ canvas, userEvent }: Play) => {
  await userEvent.click(await canvas.findByText('Teo'))
  await canvas.findByText('PIN de Teo')
}
export const PhoneLocked = { ...onPhone(), play: askPin }

/** From alone to a group, in place: the first one tapped chooses. */
export const PhoneGroupStart = {
  ...onPhone(),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText('Assistir em grupo'))
    await canvas.findByText('Comece por quem escolhe o título.')
    await userEvent.click(await canvas.findByText('Iara'))
    await canvas.findByText('Iara escolhe. Inclua quem vai assistir junto.')
    await userEvent.click(await canvas.findByText('Bia'))
    await canvas.findByText('Continuar com 2 pessoas')
  },
}

/** The Início of a group is asked for while she still looks at it (#4869). */
export const PhoneGroupPrepared = {
  ...onPhone({ last: TOGETHER, saysPrepared: true }),
  play: async ({ canvas }: Pick<Play, 'canvas'>) => {
    await canvas.findByText('Preparado: Ana e Iara')
  },
}

/** Assistir junto, the shared sheet over the page (#2885). */
export const PhoneTogether = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="today">
      <WatchTogether
        unlock={async () => undefined}
        profiles={HOUSEHOLD}
        viewers={HOUSEHOLD.slice(0, 1)}
        apply={press}
      />
    </ScreenFrame>
  ),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText('Assistir junto'))
    if (!document.body.textContent?.includes('Quem vai assistir?'))
      throw new Error('The sheet did not open')
  },
}

export const TV = onTV()
export const TVOne = onTV({ profiles: householdOf(1) })
export const TVTwo = onTV({ profiles: householdOf(2) })
export const TVThree = onTV({ profiles: householdOf(3) })
export const TVFive = onTV({ profiles: householdOf(5) })
export const TVSeven = onTV({ profiles: householdOf(7) })
export const TVLongNames = onTV({ profiles: LONG_NAMES })
export const TVGroup = onTV({ last: TOGETHER })
export const TVLocked = { ...onTV(), play: askPin }

/** After many wrong PINs, the page says how long the profile waits (#3675). */
const waits = {
  unlock: () =>
    Promise.reject<undefined>(
      Object.assign(new Error('300'), { code: 'wait' }),
    ),
}
const tooMany = async (play: Play) => {
  await askPin(play)
  await play.userEvent.click(await play.canvas.findByText('Desbloquear'))
  await play.canvas.findByText('Muitas tentativas. Tente de novo em 5 minutos.')
}
export const PhoneWaits = { ...onPhone(waits), play: tooMany }
export const TVWaits = { ...onTV(waits), play: tooMany }

/** From "Assistir em grupo" in the menu of the face (#3673). */
function FromMenu() {
  const [open, setOpen] = useState(false)
  if (open) return <Perfis television group />
  return <ListRow title="Assistir em grupo" onPress={() => setOpen(true)} />
}

/** The remote starts on the first face, and stays on the one she chose. */
export const TVFromMenu = {
  ...tv,
  render: () => <FromMenu />,
  play: ({ userEvent }: Play) =>
    onTv(async () => {
      const onFace = (name: string) => () => {
        const on = document.activeElement?.getAttribute('aria-label')
        if (on !== name) throw new Error('The remote is on ' + on)
      }
      const choose = pressOn(userEvent)
      await choose('Assistir em grupo')
      await settles(onFace('Ana'))
      await choose('Iara')
      await settles(onFace('Iara, escolhe o título'))
    }),
}

/** The title behind the face in focus (#3971): Ana's, and Teo's before his
 * PIN; Iara has none, and Bia's does not come. */
const BEHIND: Record<string, TitleBehind | null> = {
  ana: { title: 'O Farol de Areia', backdrop },
  iara: null,
  teo: { title: 'Maré Baixa', backdrop: white },
}
const titleBehind = async (person: string) => {
  if (!(person in BEHIND)) throw new Error('offline')
  return BEHIND[person] ?? null
}
const behind = () =>
  document.querySelector('[data-testid="title-behind"]')?.textContent ?? ''
const isBehind = (title: string) => () => {
  if (behind() !== title) throw new Error(`Behind the faces: "${behind()}"`)
}
const focusOn = async (name: string) => {
  const face = await find('[role=button]', name)
  ;(face as HTMLElement).focus()
}

export const TVTitle = {
  ...onTV({ titleBehind }),
  play: () => settles(isBehind('O Farol de Areia')),
}

/** Each face with its own, never the one of the face before. */
export const TVTitleOfEach = {
  ...onTV({ titleBehind }),
  play: async () => {
    await settles(isBehind('O Farol de Areia'))
    await focusOn('Iara')
    await settles(isBehind(''))
    await focusOn('Bia, perfil infantil, classificação até 10 anos')
    await settles(isBehind(''))
    await focusOn('Teo, protegido por PIN')
    await settles(isBehind('Maré Baixa'))
  },
}

/** The PIN's page is plain. */
export const TVTitlePin = {
  ...onTV({ titleBehind }),
  play: async (play: Play) => {
    await settles(isBehind('O Farol de Areia'))
    await askPin(play)
    await settles(isBehind(''))
  },
}
