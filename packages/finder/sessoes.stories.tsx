import { SessionsScreen } from './sessions-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { storySessions } from './story-sessions'

// Sessões on the phone and the TV (#2723): the Casa's Sessões, the open
// ones first, the way in with a Código, and Pedir filme with Ana and Iara
// in the room. The page scrolls on its own, in her shell.

export default {
  title: 'Screens/Sessoes',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const access = storySessions({
  listed: [
    { id: 's-1220', date: '2026-12-20T21:10:00Z', active: ['iara', 'ana'] },
    { id: 's-1218', date: '2026-12-18T20:40:00Z', active: ['teo', 'ana'] },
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
