import { useState } from 'react'
import { View } from 'react-native'
import { Stars, StarScale } from './star-scale'
import { framed, phone, tv } from './story-rooms'

// The scale of a Nota in stars on the phone and the TV (#2939), and a Nota
// written: hers in the velvet, the app's in amber.

export default { title: 'Screens/Star scale', decorators: [framed] }

/** The Notas the scale gave, in order. */
const saved: number[] = []
const save = (rating: number) => void saved.push(rating)

function Scale({ focus = false }: { focus?: boolean }) {
  const [rating, setRating] = useState(8)
  return (
    <View className="gap-6 p-4">
      <StarScale
        title="Sua nota"
        rating={rating}
        focus={focus}
        choose={(value) => {
          save(value)
          setRating(value)
        }}
      />
      <StarScale title="Nota de Ana (opcional)" choose={save} />
      <Stars rating={rating} lead="Sua nota ·" />
      <Stars rating={8.6} predicted confidence={0.84} />
    </View>
  )
}

type Play = {
  canvas: {
    getAllByRole: (role: string, by: { name: string }) => HTMLElement[]
  }
  userEvent: {
    click: (element: HTMLElement) => Promise<void>
    keyboard: (keys: string) => Promise<void>
  }
}

const half =
  ({ canvas }: Play) =>
  (rating: string) =>
    canvas.getAllByRole('button', { name: `${rating} de 5 estrelas` })[0]!

function check(holds: boolean, what: string) {
  if (!holds) throw new Error(what)
}

const isSelected = (element: HTMLElement) =>
  element.getAttribute('aria-selected') === 'true'

/** A tap on either half; an old 8 opens on 4 stars. */
export const Phone = {
  ...phone,
  render: () => <Scale />,
  play: async (story: Play) => {
    saved.length = 0
    const at = half(story)
    check(isSelected(at('4')), 'An 8 did not open on 4 stars')
    check(at('4').offsetHeight >= 44, 'A half is under 44px tall')
    await story.userEvent.click(at('4,5'))
    check(saved.join() === '9', 'The left half of the fifth is not a 9')
    check(isSelected(at('4,5')), 'The scale did not take the Nota')
  },
}

/** The remote walks half by half, and only OK gives the Nota. */
export const TV = {
  ...tv,
  render: () => <Scale focus />,
  play: async (story: Play) => {
    saved.length = 0
    half(story)('3,5').focus()
    check(saved.length === 0, 'The focus alone gave a Nota')
    await story.userEvent.keyboard('{Enter}')
    check(saved.join() === '7', 'OK did not give the half in focus')
  },
}
