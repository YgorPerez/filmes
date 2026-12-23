import type { ComponentProps } from 'react'
import { Text } from 'react-native'
import { Choice, label } from './access'
import { Catalog } from './cinema'
import type { ShelfData } from './client'
import { deviceDestinations } from './navigation'
import { ScreenFrame } from './story-screen'
import { framed, framedInBars, phone, tv } from './story-rooms'
import { ANA, noChoices, SHELF } from './story-titles'
import { ViewingChoices } from './viewing-choices'

// Início on the phone and the TV (#2723, path `/`): her Prateleiras as
// `home-screen.tsx` lays them out. On the phone, the hero over
// Continuar assistindo, Pedir filme and the rows, the tab bar under them;
// on the TV, the focused title's preview over the rows, with the Catálogo's
// own rail. The Notas to settle come first and there are none; the phone's
// Pedidos (PhoneInbox) show nothing with no request, so they stay out.

export default {
  title: 'Screens/Inicio',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const OFFSET = { x: 0, y: 0, index: 0 }

/** Nothing to show: her shelves did not come. */
const NO_SHELF: ShelfData = { title: '', films: [] }

function Inicio({
  television,
  shelf = SHELF,
  ...rest
}: {
  television: boolean
  shelf?: ShelfData
} & Pick<
  ComponentProps<typeof Catalog>,
  'dismissInvitation' | 'recovery' | 'retry' | 'saved'
>) {
  const menu = deviceDestinations({
    television,
    person: ANA.person,
    account: ANA.person,
  }).map(({ id, label, icon }) => ({ id, name: label, icon, go: press }))
  return (
    // The TV's Catálogo draws its own rail, so the shell gives none there.
    <ScreenFrame
      television={television}
      tab={television ? undefined : 'today'}
      scrolls={false}
    >
      <ViewingChoices person={ANA.person} request={noChoices} />
      <Catalog
        chooser={ANA.name}
        attendees={[ANA.name]}
        openSession={press}
        offset={OFFSET}
        saveOffset={press}
        resume={press}
        select={press}
        {...rest}
        shelf={shelf}
        tv={television}
        menu={menu}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Inicio television={false} /> }

/** Under the phone's system bars (#2885): the page starts below the status
 * bar, and the tab bar paints under the gesture bar. */
export const PhoneInBars = {
  ...phone,
  decorators: [framedInBars],
  render: () => <Inicio television={false} />,
}

export const TV = { ...tv, render: () => <Inicio television /> }

/** Shelves kept on the TV, with newer ones to load: beside the title, so the
 * first row's heading stays on the page (#2918). */
export const TVSaved = {
  ...tv,
  render: () => (
    <Inicio
      television
      saved={
        <>
          <Text className={label}>Salvo em 22/12/2026, 23:18</Text>
          <Choice onPress={press}>
            <Text className={label}>Atualizar Prateleiras</Text>
          </Choice>
        </>
      }
    />
  ),
}

// Her Sessão in progress takes the hero's place.
const SESSION: ShelfData = { ...SHELF, session: 'sessao' }

export const PhoneSession = {
  ...phone,
  render: () => <Inicio television={false} shelf={SESSION} />,
}

export const TVSession = {
  ...tv,
  render: () => <Inicio television shelf={SESSION} />,
}

/** Her taste is new: the invitation over the rows. */
export const PhoneInvitation = {
  ...phone,
  render: () => <Inicio television={false} dismissInvitation={press} />,
}

export const TVInvitation = {
  ...tv,
  render: () => <Inicio television dismissInvitation={press} />,
}

export const PhoneFailed = {
  ...phone,
  render: () => (
    <Inicio
      television={false}
      shelf={NO_SHELF}
      recovery="failed"
      retry={press}
    />
  ),
}

export const TVFailed = {
  ...tv,
  render: () => (
    <Inicio television shelf={NO_SHELF} recovery="failed" retry={press} />
  ),
}

/** No picture of the title came: only the words, never an empty box. */
const NO_PICTURE: ShelfData = {
  ...SHELF,
  home: {
    shelves: (SHELF.home?.shelves ?? []).map((row) => ({
      ...row,
      films: row.films.map((film) => ({
        ...film,
        poster: undefined,
        backdrop: undefined,
      })),
    })),
  },
}

export const PhoneNoPicture = {
  ...phone,
  render: () => <Inicio television={false} shelf={NO_PICTURE} />,
}
