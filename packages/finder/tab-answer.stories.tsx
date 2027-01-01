import { useEffect, useState } from 'react'
import { DeviceEventEmitter, Text, View } from 'react-native'
import { deviceDestinations } from './navigation'
import type { PhoneShell } from './launch-shell'
import { PhoneTabs } from './phone-tabs'
import { hardwareBack } from './story-react-native'
import { framed, phone } from './story-rooms'
import { ORIGIN } from './story-you'

// What a tap on the phone's tabs does first (#4816): the bar lights the tab in
// a drawing of its own, and only then the page is built.

export default {
  title: 'Screens/Toque na aba',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

type Play = { canvasElement: HTMLElement }

/** What the app was asked, with the tab lit and the page shown by then. */
let asked: string[] = []

/** The tab with the rule over it: the web build says no selected state. */
const lit = () =>
  [...document.querySelectorAll('[role="tab"]')]
    .find((tab) => tab.firstElementChild?.getBoundingClientRect().height === 3)
    ?.getAttribute('aria-label')
const shown = () => document.querySelector('[data-testid="page"]')?.textContent
const note = (what: string) => asked.push(`${what}: ${lit()} > ${shown()}`)

type Room = {
  /** A tab whose page never opens. */
  refuses?: string
  mode?: PhoneShell
}
let ready = false
let arrive = () => undefined as void

function Tabs({ refuses, mode = 'live' }: Room) {
  const [tab, open] = useState<string>('today')
  const [shell, setShell] = useState(mode)
  useEffect(() => {
    ready = shell === 'live'
    arrive = () => setShell('live')
  }, [shell])
  const items = deviceDestinations(false).map(({ id, label, icon }) => ({
    id,
    name: label,
    icon,
    go: () => {
      note(label)
      if (id !== refuses) open(id)
    },
  }))
  useEffect(() => {
    const back = DeviceEventEmitter.addListener('hardwareBackPress', () => {
      note('Voltar')
      open('today')
    })
    return () => back.remove()
  }, [])
  return (
    <View>
      <Text testID="page" className="text-body text-fg">
        {items.find(({ id }) => id === tab)?.name}
      </Text>
      <PhoneTabs mode={shell} current={tab} items={items} origin={ORIGIN} />
    </View>
  )
}

const tap = (name: string) => {
  const tab = document.querySelector<HTMLElement>(
    `[role="tab"][aria-label="${name}"]`,
  )
  if (!tab) throw Error(`No tab ${name}`)
  tab.click()
}

/** Wait for the shell commit as well as the visible result: cancelling a
 * choice can leave the same page and tab on both sides of arrival. */
async function ends(wanted: string[], on: string, page = on, live = true) {
  const state = () => JSON.stringify([ready, asked, lit(), shown()])
  const want = JSON.stringify([live, wanted, on, page])
  for (let i = 0; i < 60 && state() !== want; i++)
    await new Promise(requestAnimationFrame)
  if (state() !== want) throw Error(`${state()}, not ${want}`)
}

const story = (play: () => Promise<void>, room: Room = {}) => ({
  ...phone,
  render: () => <Tabs {...room} />,
  play: async ({ canvasElement }: Play) => {
    if (!canvasElement.querySelector('[role="tab"]')) throw Error('No tabs')
    asked = []
    await play()
  },
})

/** The tab is lit on the screen before its page is asked for. */
export const LitFirst = story(async () => {
  tap('Amigos')
  await ends(['Amigos: Amigos > Início'], 'Amigos')
  // Her lit tab starts its page over.
  tap('Amigos')
  await ends(['Amigos: Amigos > Início', 'Amigos: Amigos > Amigos'], 'Amigos')
})

/** Of two quick taps, only the last one's page is built. */
export const LastTap = story(async () => {
  tap('Explorar')
  tap('Sessões')
  await ends(['Sessões: Sessões > Início'], 'Sessões')
})

/** Back right after a tap goes after it, on the page she asked for. */
export const BackAfterTap = story(async () => {
  tap('Explorar')
  // The bar is drawn, and no timer ran: Back is the next thing the app hears.
  for (let i = 0; i < 5; i++) await Promise.resolve()
  if (!hardwareBack()) throw Error('Back left the app')
  await ends(
    ['Explorar: Explorar > Início', 'Voltar: Explorar > Explorar'],
    'Início',
  )
})

/** A page that does not open leaves the tab she is on lit. */
export const Refused = story(
  async () => {
    tap('Sessões')
    await ends(['Sessões: Sessões > Início'], 'Início')
  },
  { refuses: 'sessions' },
)

const nothingAsked = (on: string) => ends([], on, 'Início', false)

/** A tap on the bar of a cold launch lights the tab, and opens its page once
 * her shell is there (#5054): it used to be lost. */
export const AtLaunch = story(
  async () => {
    for (const tab of document.querySelectorAll<HTMLElement>('[role="tab"]')) {
      if (getComputedStyle(tab).pointerEvents === 'none')
        throw Error('The bar takes no tap')
      if (tab.closest('[aria-hidden="true"]') || tab.tabIndex < 0)
        throw Error('The launch tabs are out of reach')
    }
    tap('Sessões')
    tap('Explorar')
    await nothingAsked('Explorar')
    arrive()
    await ends(['Explorar: Explorar > Início'], 'Explorar')
  },
  { mode: 'launch' },
)

/** Back, or a tap on Início, gives up the tab tapped at a launch. */
export const LaunchGivenUp = story(
  async () => {
    tap('Explorar')
    await nothingAsked('Explorar')
    if (!hardwareBack()) throw Error('Back left the app')
    await nothingAsked('Início')
    tap('Amigos')
    await nothingAsked('Amigos')
    tap('Início')
    await nothingAsked('Início')
    arrive()
    await ends([], 'Início')
  },
  { mode: 'launch' },
)

/** No tab can be reached while the server checks the new profile (#3671). */
export const ChangingProfile = story(
  async () => {
    for (const tab of document.querySelectorAll<HTMLElement>('[role="tab"]')) {
      if (!tab.closest('[aria-hidden="true"]') || tab.tabIndex >= 0)
        throw Error('A profile change exposes a tab')
      tab.click()
    }
    arrive()
    await ends([], 'Início')
  },
  { mode: 'still' },
)
