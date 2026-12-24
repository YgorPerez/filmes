import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { PairedFriends } from './tv-social'
import { ACCOUNT, BLOCK_ROUTE, TV_CLIENT } from './story-you'
import { BlockScreen } from './feed-block'

// Amigos on the phone and the TV (#2723, #2987): what the ones Ana follows
// watched and the Resenhas, with Adicionar and whom she follows beside
// the title. The phone's tab reads it as her
// Conta; the TV, from the menu, as the profile paired with her Conta.

export default {
  title: 'Screens/Amigos',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

export const Phone = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="friends">
      <PersonalArea
        viewer="ana"
        friendsOnly
        account={ACCOUNT}
        openUrl={press}
        back={press}
        openTitle={press}
        accountChanged={press}
      />
    </ScreenFrame>
  ),
}

type Play = {
  canvas: { findByLabelText: (text: string) => Promise<HTMLElement> }
  userEvent: {
    click: (element: HTMLElement) => Promise<void>
    type: (element: HTMLElement, text: string) => Promise<void>
  }
}

/** The page Adicionar opens (#3200), with one of the suggestions followed. */
const adding = async ({ canvas, userEvent }: Play) => {
  await userEvent.click(await canvas.findByLabelText('Adicionar'))
  await canvas.findByLabelText('Nome ou endereço do Perfil')
  await userEvent.click(await canvas.findByLabelText('Seguir Iara'))
  await canvas.findByLabelText('Seguindo Iara, deixar de seguir')
}

export const PhoneAdd = { ...Phone, play: adding }

/** A name typed: the search answers without a button. */
export const PhoneAddFound = {
  ...Phone,
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByLabelText('Adicionar'))
    await userEvent.type(
      await canvas.findByLabelText('Nome ou endereço do Perfil'),
      'teo',
    )
    await canvas.findByLabelText('Seguir Teo')
  },
}

export const TV = {
  ...tv,
  render: () => (
    <ScreenFrame television tab="you">
      <PairedFriends
        client={TV_CLIENT}
        person="ana"
        back={press}
        openTitle={press}
      />
    </ScreenFrame>
  ),
}

export const TVAdd = { ...TV, play: adding }

/** What Iara saw in one week, behind the last place of her row (#2960). */
const filmsOf = (television: boolean) => () => (
  <ScreenFrame television={television} tab={television ? 'you' : 'friends'}>
    <BlockScreen
      route={BLOCK_ROUTE}
      nav={{
        account: ACCOUNT,
        me: 'ana',
        actor: 'Ana',
        paired: television,
        go: press,
        openTitle: press,
      }}
      from="Amigos"
      back={press}
    />
  </ScreenFrame>
)

export const PhoneBlock = { ...phone, render: filmsOf(false) }
export const TVBlock = { ...tv, render: filmsOf(true) }
