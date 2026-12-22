import { Catalog } from './cinema'
import { deviceDestinations } from './navigation'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ANA, noChoices, SHELF } from './story-titles'
import { ViewingChoices } from './viewing-choices'

// Início on the phone and the TV (#2723, path `/`): her Prateleiras as the
// `shelf` view lays them out in `index.tsx`. On the phone, the hero over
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

function Inicio({ television }: { television: boolean }) {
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
        shelf={SHELF}
        tv={television}
        menu={menu}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Inicio television={false} /> }

export const TV = { ...tv, render: () => <Inicio television /> }
