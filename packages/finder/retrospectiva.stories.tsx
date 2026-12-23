import { PersonalStatsArea } from './personal-stats-screen'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { ACCOUNT, TV_STATS } from './story-you'

// Retrospectiva on the phone and the TV (#2723): Ana's latest year in
// review, opened straight from Sua Conta's shortcut, and the way to share it (a link
// on the phone, a QR on the TV).

export default {
  title: 'Screens/Retrospectiva',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you">
      <PersonalStatsArea
        shortcut
        account={ACCOUNT}
        from="Sua Conta"
        back={press}
      />
    </ScreenFrame>
  ),
}

export const TV = {
  ...tv,
  render: () => (
    <ScreenFrame television tab="you">
      <PersonalStatsArea shortcut tv={TV_STATS} back={press} />
    </ScreenFrame>
  ),
}
