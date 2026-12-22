import { SessionsScreen } from './sessions-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { storySessions } from './story-sessions'

// Sessões on the phone and the TV (#2723): Pedir filme with Ana and
// Iara in the room, then the Casa's Sessões, the open ones first and two on
// the same day, and the way in with a Código. As in the app, the page sits
// in the frame's own scroll and margin.

export default {
  title: 'Screens/Sessoes',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const access = storySessions({
  listed: [
    { id: 's-1220', date: '2026-12-20T21:10:00Z', people: ['Iara', 'Ana'] },
    {
      id: 's-1220b',
      date: '2026-12-20T18:40:00Z',
      film: 'tt9000101',
      people: ['Iara', 'Teo', 'Ana'],
      filmTitle: 'O Farol de Areia',
    },
    { id: 's-1213', date: '2026-12-13T19:55:00Z', told: true },
    { id: 's-1206', date: '2026-12-06T21:30:00Z', told: true },
  ],
})

const PROFILES = [
  { person: 'ana', name: 'Ana' },
  { person: 'iara', name: 'Iara' },
  { person: 'teo', name: 'Teo' },
]

function Sessoes({
  television,
  viewers = ['ana', 'iara'],
}: {
  television: boolean
  viewers?: string[]
}) {
  return (
    <ScreenFrame television={television} tab="sessions">
      <SessionsScreen
        enter={press}
        tv={television}
        access={access}
        profiles={PROFILES}
        viewers={viewers}
        chosen="ana"
        back={press}
        open={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Sessoes television={false} /> }

/** Ana alone: the hint says why Recomendar já waits (#2885). */
export const PhoneAlone = {
  ...phone,
  render: () => <Sessoes television={false} viewers={['ana']} />,
}

export const TV = { ...tv, render: () => <Sessoes television /> }
