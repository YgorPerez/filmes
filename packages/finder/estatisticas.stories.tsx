import { PersonalArea } from './personal-screens'
import { PersonalStatsArea } from './personal-stats-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ACCOUNT, TV_STATS } from './story-you'

// Estatísticas on the phone and the TV (#2723): all of Ana's time, the
// years as tabs, the Pessoas to compare, her Casa, the Notas, the calendar,
// the decades and the rankings. The phone reads them as her Conta; the TV,
// as the Casa's profile.

export default {
  title: 'Screens/Estatisticas',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you" center>
      <PersonalArea
        initial={{ person: 'ana', kind: 'stats' }}
        viewer="ana"
        friendsOnly={false}
        account={ACCOUNT}
        openUrl={press}
        back={press}
        accountChanged={press}
      />
    </ScreenFrame>
  ),
}

export const TV = {
  ...tv,
  render: () => (
    <ScreenFrame television tab="you" center>
      <PersonalStatsArea tv={TV_STATS} back={press} />
    </ScreenFrame>
  ),
}
