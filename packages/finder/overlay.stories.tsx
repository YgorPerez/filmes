import { useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { Overlay } from './overlay'
import { framed, phone, tv } from './story-rooms'

// The app's one menu (#2712), on React Native Reusables' Dialog (#2748): a
// sheet at the bottom of the phone, a panel in the middle of the TV, where
// the D-pad starts on the preferred choice. Fechar, Back and a press on the
// room behind close it.

export default { title: 'Screens/Overlay', decorators: [framed] }

function Menu({ onTv }: { onTv: boolean }) {
  const [open, setOpen] = useState(true)
  const close = () => setOpen(false)
  return (
    <View className="p-4">
      <Choice onPress={() => setOpen(true)}>
        <Text className={label}>Ordenar</Text>
      </Choice>
      {open && (
        <Overlay close={close} tv={onTv}>
          <Choice preferred selected onPress={close}>
            <Text className={label}>Mais populares</Text>
          </Choice>
          <Choice onPress={close}>
            <Text className={label}>Mais recentes</Text>
          </Choice>
          <Choice quiet onPress={close}>
            <Text className={label}>Fechar</Text>
          </Choice>
        </Overlay>
      )}
    </View>
  )
}

/** Fechar closes the menu. The Modal draws in the page's body, outside
 * the story's canvas. */
async function closes() {
  const fechar = [...document.querySelectorAll('[role="button"]')].find(
    (node) => node.textContent === 'Fechar',
  )
  if (!(fechar instanceof HTMLElement)) throw new Error('The menu did not open')
  fechar.click()
  await new Promise(requestAnimationFrame)
  if (document.body.textContent?.includes('Mais recentes'))
    throw new Error('The menu did not close')
}

export const Phone = { ...phone, render: () => <Menu onTv={false} /> }

export const PhoneCloses = {
  ...phone,
  render: () => <Menu onTv={false} />,
  play: closes,
}

export const TV = { ...tv, render: () => <Menu onTv /> }
