import type { PersonalClient } from './personal'
import { ListPage, ListScreen } from './personal-lists'
import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TvSocial } from './tv-social'
import { ACCOUNT, ORIGIN, TV_CLIENT } from './story-you'

// Listas on the phone and the TV (#2723): Ana's Listas and the way to a new
// one. The phone reads them as her Conta; the TV shows them as cards the
// D-pad walks, with Criar Lista and the field for a shared Lista's link.

export default {
  title: 'Screens/Listas',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="you">
      <PersonalArea
        initial={{ person: 'ana', kind: 'lists' }}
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
    <ScreenFrame television tab="you">
      <TvSocial
        origin={ORIGIN}
        section="lists"
        client={TV_CLIENT}
        person="ana"
        back={press}
      />
    </ScreenFrame>
  ),
}

function PhoneList({ account }: { account: PersonalClient }) {
  return (
    <ScreenFrame television={false} tab="you">
      <ListScreen
        nav={{ account, me: 'ana', actor: 'ana', go: press }}
        id="a1b2c3d4e5"
        owner="ana"
        from="Listas"
        back={press}
      />
    </ScreenFrame>
  )
}

/** The same Lista, as someone else finds it. */
const VISITED: PersonalClient = {
  ...ACCOUNT,
  list: async (id, owner) => ({
    ...(await ACCOUNT.list(id, owner)),
    viewer: 'other',
  }),
}

const readVisited = () => VISITED.list('a1b2c3d4e5', 'ana')

function TvList() {
  return (
    <ScreenFrame television tab="you">
      <ListPage read={readVisited} from="Amigos" back={press} />
    </ScreenFrame>
  )
}

/** One Lista opened (#2871): the same page on both, with her editor on hers
 * and the films on another's. */
export const PhoneOwn = {
  ...phone,
  render: () => <PhoneList account={ACCOUNT} />,
}
export const PhoneVisited = {
  ...phone,
  render: () => <PhoneList account={VISITED} />,
}
export const TVVisited = { ...tv, render: () => <TvList /> }
