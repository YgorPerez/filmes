import { Ratings } from './access'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ANA } from './story-titles'

// Registrar que vi (#2884), from its button to the word that it was saved. The
// TV's focus never loses its place: Salvar stays while it saves, and the word
// that comes after it is a stop of its own.

export default {
  title: 'Screens/Registrar que vi',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

let answer: () => void = () => undefined

const steps = (television: boolean) => (
  <ScreenFrame television={television} tab="explore">
    <Ratings
      viewers={[ANA]}
      save={() =>
        new Promise((resolve) => {
          answer = () => resolve()
        })
      }
    />
  </ScreenFrame>
)

type Play = {
  canvas: {
    getByRole: (role: string, options: { name: string }) => HTMLElement
    findByText: (text: string) => Promise<HTMLElement>
  }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** As far as Salvar, which waits for the answer. */
async function saves({ canvas, userEvent }: Play) {
  await userEvent.click(
    canvas.getByRole('button', { name: 'Registrar que vi' }),
  )
  await userEvent.click(canvas.getByRole('button', { name: '4 de 5 estrelas' }))
  const save = canvas.getByRole('button', { name: 'Salvar' })
  save.focus()
  await userEvent.click(save)
  await canvas.findByText('Salvando…')
  if (document.activeElement !== save) throw new Error('Salvar lost the focus')
}

async function saved(play: Play) {
  await saves(play)
  answer()
  await play.canvas.findByText('Assistida sincronizada.')
}

export const Phone = { ...phone, render: () => steps(false), play: saved }

export const TV = { ...tv, render: () => steps(true), play: saves }

export const TVSaved = { ...tv, render: () => steps(true), play: saved }
