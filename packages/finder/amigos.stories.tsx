import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { PairedFriends } from './tv-social'
import {
  ACCOUNT,
  BLOCK_ROUTE,
  CLOSED_ACCOUNT,
  TV_CLIENT,
  TV_WITHOUT_CONTA,
  WITHOUT_CONTA,
} from './story-you'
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

const onPhone = (account: typeof ACCOUNT) => () => (
  <ScreenFrame television={false} tab="friends">
    <PersonalArea
      viewer="ana"
      friendsOnly
      account={account}
      openUrl={press}
      back={press}
      openTitle={press}
      accountChanged={press}
    />
  </ScreenFrame>
)

export const Phone = { ...phone, render: onPhone(ACCOUNT) }

/** A profile of the Casa without a Conta (#3680): no Feed to show. */
const withoutConta = async ({ canvas }: Play) => {
  await canvas.findByText(/^Este perfil não tem Conta/)
}
export const PhoneWithoutConta = {
  ...phone,
  render: onPhone(WITHOUT_CONTA),
  play: withoutConta,
}

type Play = {
  canvas: {
    findByLabelText: (text: string) => Promise<HTMLElement>
    findByText: (text: string | RegExp) => Promise<HTMLElement>
  }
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

/** Her invite (#3201): the QR, and the day the link works until. */
const inviting = async ({ canvas, userEvent }: Play) => {
  await userEvent.click(await canvas.findByLabelText('Adicionar'))
  await userEvent.click(await canvas.findByText('Mostrar meu QR'))
  await canvas.findByLabelText('QR do seu convite')
  await canvas.findByText(/^Vale até 26\/11\/2026/)
}

/** A closed Perfil, asked to open before the invite is made. */
const closed = async ({ canvas, userEvent }: Play) => {
  await userEvent.click(await canvas.findByLabelText('Adicionar'))
  await userEvent.click(await canvas.findByText('Mostrar meu QR'))
  await canvas.findByText('Seu Perfil está fechado')
}

export const PhoneInvite = { ...Phone, play: inviting }

/** She opens it there, and the QR she asked for comes. */
export const PhoneInviteClosed = {
  ...phone,
  render: onPhone(CLOSED_ACCOUNT),
  play: closed,
}
export const PhoneInviteOpened = {
  ...PhoneInviteClosed,
  play: async (play: Play) => {
    await closed(play)
    await play.userEvent.click(
      await play.canvas.findByText('Abrir meu Perfil e continuar'),
    )
    await play.canvas.findByLabelText('QR do seu convite')
  },
}

const onTv = (client: typeof TV_CLIENT) => () => (
  <ScreenFrame television tab="you">
    <PairedFriends
      client={client}
      person="ana"
      back={press}
      openTitle={press}
    />
  </ScreenFrame>
)

export const TV = { ...tv, render: onTv(TV_CLIENT) }

export const TVComentarios = {
  ...tv,
  render: () => (
    <ScreenFrame television tab="you">
      <PairedFriends
        client={{
          ...TV_CLIENT,
          friends: () => ({
            ...ACCOUNT,
            reactions: async (target: string) => ({
              target,
              owner: 'iara',
              viewer: 'ana',
              hearts: 1,
              hearted: false,
              total: 0,
              comments: [],
              more: false,
            }),
          }),
        }}
        person="ana"
        back={press}
        initial={{
          kind: 'reactions',
          target: 'diary:1',
          title: 'Resenha de Iara',
        }}
      />
    </ScreenFrame>
  ),
  play: async ({ canvas }: Play) => {
    await canvas.findByText(/^Agindo como Ana/)
    await canvas.findByText('Curtir')
    await canvas.findByLabelText('Comentar')
  },
}

export const TVWithoutConta = {
  ...tv,
  render: onTv(TV_WITHOUT_CONTA),
  play: withoutConta,
}
export const TVAdd = { ...TV, play: adding }
export const TVInvite = { ...TV, play: inviting }
export const TVInviteClosed = {
  ...tv,
  render: onTv({ ...TV_CLIENT, friends: () => CLOSED_ACCOUNT }),
  play: closed,
}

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
