import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { framed, phone, tv } from './story-rooms'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './ui/dropdown-menu'

// The app's one menu (#2712), React Native Reusables' DropdownMenu (#2748):
// a sheet at the bottom of the phone, a panel in the middle of the TV,
// where the D-pad starts on the preferred item. Its trigger again, an item,
// Back and a press on the room behind close it.

export default { title: 'Screens/DropdownMenu', decorators: [framed] }

const press = () => undefined

function Menu({ onTv }: { onTv: boolean }) {
  return (
    <View className="p-4">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Choice compact={!onTv}>
            <Text className={label}>Ordenar ▾</Text>
          </Choice>
        </DropdownMenuTrigger>
        <DropdownMenuContent side={onTv ? 'center' : 'bottom'}>
          <DropdownMenuLabel>Ordenar</DropdownMenuLabel>
          <DropdownMenuItem asChild onPress={press}>
            <Choice preferred selected>
              <Text className={label}>Mais populares</Text>
            </Choice>
          </DropdownMenuItem>
          <DropdownMenuItem asChild onPress={press}>
            <Choice>
              <Text className={label}>Mais recentes</Text>
            </Choice>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </View>
  )
}

type Play = {
  canvas: { getByText: (text: string) => HTMLElement }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

const shown = () => document.body.textContent?.includes('Mais recentes')

/** The menu opened from its trigger, as a person opens it. */
async function open({ canvas, userEvent }: Play) {
  await userEvent.click(canvas.getByText('Ordenar ▾'))
  if (!shown()) throw new Error('The menu did not open')
}

/** An item closes it. The Modal draws in the page's body, outside the
 * story's canvas. */
async function closes(play: Play) {
  await open(play)
  const item = [...document.querySelectorAll('[role="button"]')].find(
    (node) => node.textContent === 'Mais recentes',
  )
  if (!(item instanceof HTMLElement)) throw new Error('No item')
  await play.userEvent.click(item)
  if (shown()) throw new Error('The menu did not close')
}

export const Phone = { ...phone, render: () => <Menu onTv={false} /> }

export const PhoneOpen = {
  ...phone,
  render: () => <Menu onTv={false} />,
  play: open,
}

export const PhoneCloses = {
  ...phone,
  render: () => <Menu onTv={false} />,
  play: closes,
}

export const TVOpen = { ...tv, render: () => <Menu onTv />, play: open }
