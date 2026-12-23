import { SessionsScreen } from './sessions-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { storySessions } from './story-sessions'

// Sessões on the phone and the TV (#2723): the way to Pedir filme
// (`pedir.stories.tsx`), then the Casa's Sessões, the open ones first and
// two on the same day, and the way in with a Código. As in the app, the page sits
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

function Sessoes({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="sessions">
      <SessionsScreen
        enter={press}
        access={access}
        ask={press}
        back={press}
        open={press}
      />
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Sessoes television={false} /> }

export const TV = { ...tv, render: () => <Sessoes television /> }
