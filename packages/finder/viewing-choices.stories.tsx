import { View } from 'react-native'
import { framed, phone, tv } from './story-rooms'
import { ViewingChoices } from './viewing-choices'

// Two Notas of the same watch, one saved and one of this device: which one
// stays (#2967 says both in stars).

export default { title: 'Screens/ViewingChoices', decorators: [framed] }

const request = async () => ({
  choices: [
    { id: 'a', title: 'O Farol de Areia', day: '20/11', mine: 9, current: 6 },
    { id: 'b', title: 'Cais 2', day: '19/11', mine: 1, current: 0 },
  ],
})

const render = () => (
  <View className="gap-6 p-4">
    <ViewingChoices person="ana" request={request} />
  </View>
)

type Play = {
  canvas: { findByText: (text: string) => Promise<HTMLElement> }
}

/** Both Notas in stars, and a watch saved without one. */
async function play({ canvas }: Play) {
  await canvas.findByText('Manter a nota salva · 3 de 5 estrelas')
  await canvas.findByText('Usar a deste aparelho · 4,5 de 5 estrelas')
  await canvas.findByText('Manter sem nota')
}

const refuses = async (_: string, body: object) => {
  if ('id' in body) throw new Error('No store')
  return request()
}

/** A choice that failed leaves both there, to be chosen again. */
export const PhoneFailed = {
  ...phone,
  render: () => (
    <View className="gap-6 p-4">
      <ViewingChoices person="ana" request={refuses} />
    </View>
  ),
  play: async (room: Play) => {
    await play(room)
    const saved = await room.canvas.findByText('Manter sem nota')
    saved.click()
    for (let after = 0; after < 5; after++)
      await new Promise(requestAnimationFrame)
    await play(room)
  },
}

export const Phone = { ...phone, render, play }
export const Tv = { ...tv, render, play }
