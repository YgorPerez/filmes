import { useState } from 'react'
import { View } from 'react-native'
import { Catalog } from './cinema'
import { homePlace } from './home-place'
import { phoneShell, type LaunchShell } from './launch-shell'
import { PageSkeleton } from './page-skeleton'
import { PhoneHeader } from './phone-header'
import { launchTabs, PhoneTabs } from './phone-tabs'
import { framed, phone } from './story-rooms'
import { ANA, SHELF } from './story-titles'
import { ORIGIN } from './story-you'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { useViewport } from './viewport-root'

// A cold launch on the phone (#3416): Início's skeleton inside the header and
// the tabs the last launch had, then Início, as `index.tsx` puts them.

export default {
  title: 'Screens/Abertura',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Launch({ last }: { last: LaunchShell | null }) {
  const [came, come] = useState(false)
  const [place] = useState(homePlace)
  const { height } = useViewport()
  const chrome = phoneShell({
    screen: { kind: came ? 'shelf' : 'start' },
    shell: came,
    tab: came,
    launching: came ? null : last,
  })
  return (
    <View style={{ height }}>
      {chrome && (
        <PhoneHeader
          onHome={press}
          origin={ORIGIN}
          viewers={came ? [ANA] : last?.face && [last.face]}
          menu={
            came
              ? {
                  profiles: () => [ANA],
                  viewers: [ANA],
                  casa: true,
                  unlock: async () => undefined,
                  change: press,
                  rows: {},
                }
              : undefined
          }
        />
      )}
      <View className="flex-1">
        {came ? (
          <Catalog
            chooser={ANA.name}
            attendees={[ANA.name]}
            openSession={press}
            ask={press}
            repeatSession={async () => undefined}
            place={place}
            explore={press}
            resume={press}
            select={press}
            shelf={SHELF}
            tv={false}
          />
        ) : (
          <PageSkeleton shape="home" />
        )}
      </View>
      {chrome && (
        <PhoneTabs
          still={chrome === 'still'}
          current="today"
          items={launchTabs(last ?? {}, true, ORIGIN)}
        />
      )}
      {!came && (
        <View className="absolute right-0 bottom-20">
          <Button onPress={() => come(true)}>
            <Text>Chegou</Text>
          </Button>
        </View>
      )}
    </View>
  )
}

type Room = { canvasElement: HTMLElement }

const box = (at: Element) => {
  const { top, left, width, height } = at.getBoundingClientRect()
  return [top, left, width, height].map(Math.round).join(' ')
}

/** The first block, the logo and every tab are where they were once Início is
 * there, and no tab answers before. */
async function nothingMoves({ canvasElement }: Room) {
  const find = (name: string) => {
    const at = canvasElement.querySelector(name)
    if (!at) throw new Error('No ' + name)
    return at
  }
  const tabs = () => [
    ...canvasElement.querySelectorAll('[data-testid^="menu/"]'),
  ]
  const block = box(find('[data-testid="hero-skeleton"]'))
  const face = () => find('[data-testid="face"]')
  const launched = face()
  const place = box(launched)
  if (!launched.hasAttribute('disabled') && launched.ariaDisabled !== 'true')
    throw new Error('The face answers before her shell is there')
  const still = tabs()
  const before = still.map(box).join()
  for (const tab of still)
    if (getComputedStyle(tab).pointerEvents !== 'none')
      throw new Error('A tab answers before her shell is there')
  ;[...canvasElement.querySelectorAll('button,[role="button"]')]
    .filter((at): at is HTMLElement => at.textContent === 'Chegou')
    .forEach((at) => at.click())
  for (let tries = 0; !canvasElement.querySelector('[data-testid="hero"]');)
    if (tries++ > 100) throw new Error('Início did not come')
    else await new Promise(requestAnimationFrame)
  const hero = box(find('[data-testid="hero"]'))
  if (hero !== block)
    throw new Error(`The first block moved: ${block} to ${hero}`)
  if (face() !== launched || box(face()) !== place)
    throw new Error('The face moved, or was drawn again')
  if (tabs().map(box).join() !== before || !still.length)
    throw new Error('The tabs moved')
  if (tabs().some((tab, i) => tab !== still[i]))
    throw new Error('The tabs were drawn again')
}

export const Phone = {
  ...phone,
  render: () => <Launch last={{ face: ANA }} />,
  play: async (room: Room) => {
    // Her initial, on her colour, from the first frame.
    const face = room.canvasElement.querySelector('[data-testid="face"]')
    if (face?.textContent !== 'A') throw new Error('No face at the launch')
    await nothingMoves(room)
  },
}

/** The last version kept no face: its place is there. */
export const PhoneNoFace = {
  ...phone,
  render: () => <Launch last={{}} />,
  play: nothingMoves,
}

/** Nothing kept, or the last launch was on the login: no shell to expect. */
export const PhoneUnknown = { ...phone, render: () => <Launch last={null} /> }
