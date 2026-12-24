import { GridRating } from './grid-rating'
import { FILMS } from './story-films'
import { framed, phone, tv } from './story-rooms'
import { ANA, FILM_PAGE, titleClient } from './story-titles'

// Her scale of Notas over a card, which Já vi and Dar notas open: the ten
// Notas and, for a title with none, Vi sem nota (#2841).

export default { title: 'Screens/GridRating', decorators: [framed] }

const [film] = FILMS
const you = FILM_PAGE.you && { ...FILM_PAGE.you, rating: undefined }

const page = (watched: boolean, seenElsewhere?: string) => ({
  ...FILM_PAGE,
  you: you && { ...you, watched, seenElsewhere },
})

const scale = (watched: boolean, seenElsewhere?: string) => (
  <GridRating
    profile={ANA}
    film={film}
    client={{
      ...titleClient(page(watched, seenElsewhere)),
      unseeTitle: async (_person, _film, undo) =>
        undo
          ? { notice: 'Desfeito: voltou tudo como estava.', page: page(true) }
          : {
              notice:
                'Não vi: o Já visto, a nota e o que você registrou saíram.',
              page: page(false),
              undoMs: 10_000,
            },
    }}
    close={() => undefined}
  />
)

/** A button of the scale, once her page has answered. */
async function button(text: string) {
  for (let i = 0; i < 50; i++) {
    const node = [...document.querySelectorAll('[role="button"]')].find(
      (item) => item.textContent === text,
    )
    if (node instanceof HTMLElement) return node
    await new Promise(requestAnimationFrame)
  }
  throw new Error('No ' + text)
}

type Play = {
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}

/** Não vi stays on the scale, with its Desfazer (#2853). */
async function unsees({ userEvent }: Play) {
  await userEvent.click(await button('Não vi'))
  await button('Desfazer')
  await button('Vi sem nota')
}

export const Phone = { ...phone, render: () => scale(false) }

export const TV = { ...tv, render: () => scale(false) }

/** Seen already, with no Nota: the option is the chosen one. */
export const PhoneSeen = { ...phone, render: () => scale(true) }

export const TVSeen = { ...tv, render: () => scale(true) }

export const PhoneUnseen = { ...phone, render: () => scale(true), play: unsees }

export const TVUnseen = { ...tv, render: () => scale(true), play: unsees }

/** The Desfazer brings the Já visto back. */
export const PhoneUndone = {
  ...phone,
  render: () => scale(true),
  play: async (play: Play) => {
    await unsees(play)
    await play.userEvent.click(await button('Desfazer'))
    await button('✓ Vi sem nota')
  },
}

/** An import's Já visto stays: the scale says where it came from. */
export const PhoneSeenElsewhere = {
  ...phone,
  render: () => scale(true, 'Você viu por seu Trakt: isso não sai por aqui.'),
}
