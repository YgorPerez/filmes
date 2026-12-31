import { useEffect, useState } from 'react'
import { DeviceEventEmitter, Text, View } from 'react-native'
import { deviceDestinations } from './navigation'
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

/** `refuses`: a tab whose page never opens. */
function Tabs({ refuses }: { refuses?: string }) {
  const [tab, open] = useState<string>('today')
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
      <PhoneTabs still={false} current={tab} items={items} origin={ORIGIN} />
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

/** The asks come to `wanted`, and the bar and the page end on `on`. */
async function ends(wanted: string[], on: string) {
  const state = () => JSON.stringify([asked, lit(), shown()])
  const want = JSON.stringify([wanted, on, on])
  for (let i = 0; i < 60 && state() !== want; i++)
    await new Promise(requestAnimationFrame)
  // Nothing more comes after it.
  await new Promise((done) => setTimeout(done, 50))
  if (state() !== want) throw Error(`${state()}, not ${want}`)
}

const story = (play: () => Promise<void>, refuses?: string) => ({
  ...phone,
  render: () => <Tabs refuses={refuses} />,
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
export const Refused = story(async () => {
  tap('Sessões')
  await ends(['Sessões: Sessões > Início'], 'Início')
}, 'sessions')
