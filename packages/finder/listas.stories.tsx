import type { PersonalClient } from './personal'
import { ListPage, ListScreen } from './personal-lists'
import { PersonalArea } from './personal-screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { TvSocial } from './tv-social'
import { ACCOUNT, ORIGIN, TV_CLIENT } from './story-you'

// Listas on the phone and the TV (#2723, #2986): Ana's Listas as cards, and
// the form of a new one behind the +, where the TV also opens a shared Lista
// by its link. The phone reads them as her Conta.

export default {
  title: 'Screens/Listas',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function PhoneLists({
  account = ACCOUNT,
  opened,
}: {
  account?: PersonalClient
  opened?: boolean
}) {
  return (
    <ScreenFrame television={false} tab="you">
      <PersonalArea
        initial={{ person: 'ana', kind: 'lists' }}
        viewer="ana"
        friendsOnly={false}
        opened={opened}
        account={account}
        openUrl={press}
        back={press}
        accountChanged={press}
      />
    </ScreenFrame>
  )
}

function TvLists({ client = TV_CLIENT }: { client?: typeof TV_CLIENT }) {
  return (
    <ScreenFrame television tab="you">
      <TvSocial
        origin={ORIGIN}
        section="lists"
        client={client}
        person="ana"
        from="Você"
        back={press}
      />
    </ScreenFrame>
  )
}

/** Before her first Lista: one message, one action. */
const NEW_ACCOUNT: PersonalClient = {
  ...ACCOUNT,
  profile: async (...of) => ({ ...(await ACCOUNT.profile(...of)), lists: [] }),
}
const NEW_TV: typeof TV_CLIENT = {
  ...TV_CLIENT,
  socialProfile: async (...of) => {
    const page = await TV_CLIENT.socialProfile(...of)
    return { ...page, profile: { ...page.profile, lists: [] } }
  },
}

/** With a new Lista that waits for the network. */
const WAITING: PersonalClient = {
  ...ACCOUNT,
  edits: (person) => ({
    ...ACCOUNT.edits(person),
    pending: async () => [
      {
        id: 'espera',
        person,
        version: '',
        operation: 'create',
        list: {
          id: '',
          title: 'Para o feriado',
          description: null,
          ranked: false,
          visibility: 'private',
          items: [],
        },
      },
    ],
  }),
}

type Play = {
  canvas: {
    findByLabelText: (text: string) => Promise<HTMLElement>
    findByText: (text: RegExp) => Promise<HTMLElement>
  }
  canvasElement: HTMLElement
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Something of the open sheet, which the Modal draws outside the canvas. */
async function shown(selector: string, words: string) {
  for (let i = 0; i < 60; i++) {
    const node = [...document.querySelectorAll<HTMLElement>(selector)].find(
      (one) => (one.getAttribute('aria-label') ?? one.textContent) === words,
    )
    if (node) return node
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No ' + words)
}

/** No form shows until + is pressed; then the sheet asks for a title. */
async function creates({ canvas, canvasElement, userEvent }: Play) {
  const add = await canvas.findByLabelText('Nova Lista')
  if (canvasElement.querySelector('input'))
    throw new Error('A form shows before + is pressed')
  await userEvent.click(add)
  await shown('input, [role="button"]', 'Título')
  await userEvent.click(await shown('[role="button"]', 'Criar Lista'))
  await shown('[role="alert"]', 'Dê um título à Lista.')
}

export const Phone = { ...phone, render: () => <PhoneLists /> }
export const PhoneEmpty = {
  ...phone,
  render: () => <PhoneLists account={NEW_ACCOUNT} />,
}
/** In a profile the Casa opened (#3680), with one of her changes still here. */
export const PhoneOpenedWaiting = {
  ...phone,
  render: () => <PhoneLists account={WAITING} opened />,
  play: async ({ canvas }: Play) => {
    await canvas.findByText(/^Salvo neste aparelho/)
  },
}
export const PhoneCreating = {
  ...phone,
  render: () => <PhoneLists />,
  play: creates,
}
export const TV = { ...tv, render: () => <TvLists /> }
export const TVEmpty = { ...tv, render: () => <TvLists client={NEW_TV} /> }
export const TVCreating = { ...tv, render: () => <TvLists />, play: creates }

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
