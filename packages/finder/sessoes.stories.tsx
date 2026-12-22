import { SessionsScreen } from './sessions-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import type { SessionView } from './session-view'
import { MEMBERS, storySessions } from './story-sessions'

// Sessões on the phone and the TV (#2723): Pedir filme with Ana and
// Iara in the room, then the Casa's Sessões, the open ones first and two on
// the same day, and the way in with a Código. The page scrolls on its own, in her shell.

export default {
  title: 'Screens/Sessoes',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const open = (
  id: string,
  members: SessionView['members'],
  tonight?: SessionView['tonight'],
): SessionView => ({
  id,
  date: '',
  open: true,
  members,
  request: '',
  cards: [],
  tonight,
  revision: 'r1',
})

const access = storySessions({
  views: {
    's-1220': open(
      's-1220',
      MEMBERS.filter((m) => m.person !== 'teo'),
    ),
    's-1220b': open('s-1220b', MEMBERS, {
      film: 'tt9000101',
      title: 'O Farol de Areia',
      confirmed: true,
    }),
  },
  listed: [
    { id: 's-1220', date: '2026-12-20T21:10:00Z', active: ['Iara', 'Ana'] },
    { id: 's-1220b', date: '2026-12-20T18:40:00Z', film: 'tt9000101' },
    { id: 's-1213', date: '2026-12-13T19:55:00Z', told: true },
    { id: 's-1206', date: '2026-12-06T21:30:00Z', told: true },
  ],
})

const PROFILES = [
  { person: 'ana', name: 'Ana' },
  { person: 'iara', name: 'Iara' },
  { person: 'teo', name: 'Teo' },
]

function Sessoes({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="sessions" scrolls={false}>
      <SessionsScreen
        enter={press}
        tv={television}
        access={access}
        profiles={PROFILES}
        viewers={['ana', 'iara']}
        chosen="ana"
        back={press}
        open={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Sessoes television={false} /> }

export const TV = { ...tv, render: () => <Sessoes television /> }
