import { HouseholdFirstPage, HouseholdTechnicalPage } from './household-screen'
import type { HouseholdHome } from './household-page'
import { HOUSEHOLD } from './story-casa'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ORIGIN } from './story-you'

// The Casa on the phone and the TV (#2988): who is in it and what it has,
// and its Ajustes técnicos, which say what is on and who may change it.

export default {
  title: 'Screens/Casa no app',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Casa({
  television,
  home = HOUSEHOLD,
}: {
  television: boolean
  home?: HouseholdHome
}) {
  return (
    <ScreenFrame television={television} tab="you">
      <HouseholdFirstPage
        home={home}
        origin={ORIGIN}
        posters={television ? 8 : 4}
        back={press}
        edit={press}
        technical={press}
      />
    </ScreenFrame>
  )
}

/** Someone who is no Dono sees who can change it. */
function Technical({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you">
      <HouseholdTechnicalPage
        home={HOUSEHOLD}
        viewer="teo"
        back={press}
        edit={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Casa television={false} /> }

export const TV = { ...tv, render: () => <Casa television /> }

/** A new Casa, with nothing in it yet. */
export const PhoneEmpty = {
  ...phone,
  render: () => (
    <Casa
      television={false}
      home={{
        ...HOUSEHOLD,
        services: { chosen: [] },
        collection: [],
        wanted: [],
        technical: {
          access: false,
          devices: 1,
          debrid: null,
          deepl: false,
          openSubtitles: false,
        },
      }}
    />
  ),
}

export const PhoneTechnical = {
  ...phone,
  render: () => <Technical television={false} />,
}

export const TVTechnical = { ...tv, render: () => <Technical television /> }
