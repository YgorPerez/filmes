import { useState } from 'react'
import { View } from 'react-native'
import { TRY_AGAIN } from './announce'
import { Announcements } from './announcements'
import { useCardMarks } from './card-marks'
import { TitleCard } from './cinema'
import { GridRating } from './grid-rating'
import { FILMS } from './story-films'
import { find, type Play } from './story-press'
import { framed, phone, tv } from './story-rooms'
import { ANA, FILM_PAGE, titleClient } from './story-titles'
import type { SeenMark } from './title-card'

// Her scale of Notas over a card, which Já vi and Dar notas open: the ten
// Notas and, for a title with none, Vi sem nota (#2841). It closes at once
// (#3789): the card says the mark, and the foot of the screen what went wrong
// or Não vi's Desfazer.

export default { title: 'Screens/GridRating', decorators: [framed] }

const [film] = FILMS

/** `answers`: how each write ends, in order; the ones after the last never
 * end. */
function Scale({
  seen,
  seenElsewhere,
  answers = [],
}: {
  seen?: SeenMark
  seenElsewhere?: string
  answers?: ('saved' | 'failed')[]
}) {
  const [client] = useState(() => {
    const left = [...answers]
    const answer = (rating?: number, watched = true, undoMs?: number) => {
      const next = left.shift()
      if (!next) return new Promise<never>(() => undefined)
      if (next === 'failed') return Promise.reject(new Error('no network'))
      const you = FILM_PAGE.you && { ...FILM_PAGE.you, rating, watched }
      return Promise.resolve({
        notice: 'Salvo.',
        page: { ...FILM_PAGE, you },
        undoMs,
      })
    }
    return {
      ...titleClient(FILM_PAGE),
      createList: async () => 'a1b2c3d4e5',
      rateTitle: (_person: string, _film: string, rating: number) =>
        answer(rating),
      seenTitle: () => answer(),
      unseeTitle: (_person: string, _film: string, undo = false) =>
        undo ? answer() : answer(undefined, false, 10_000),
    }
  })
  const marks = useCardMarks(client, ANA)
  const [open, setOpen] = useState(true)
  // Without the Nota prevista, the stars on the card are hers alone.
  const card = { ...film, predicted: undefined, seen, seenElsewhere }
  if (!marks) return null
  const shown = marks.film(card)
  return (
    <View className="flex-1">
      <View testID="card" className="w-40">
        <TitleCard film={shown} />
      </View>
      {open && (
        <GridRating
          profile={ANA}
          film={shown}
          marks={marks}
          close={() => setOpen(false)}
        />
      )}
      <Announcements />
    </View>
  )
}

async function until(what: string, check: () => boolean) {
  for (let i = 0; i < 60; i++) {
    if (check()) return
    await new Promise(requestAnimationFrame)
  }
  throw new Error(what)
}

const said = (words: string) => document.body.textContent?.includes(words)
/** The card under the scale has her Já vi. */
const stamped = () => {
  const card = document.querySelector('[data-testid="card"]')
  return !!card?.textContent?.includes('✓')
}
const starred = () =>
  !!document.querySelector('[data-testid="card"] [aria-label*="estrelas"]')

const click = async ({ userEvent }: Play, words: string) =>
  userEvent.click(await find('[role=button]', words))

/** The server never answers here: the scale closes all the same. */
async function rates(play: Play) {
  await click(play, '4 de 5 estrelas')
  await until('The scale stayed open', () => !said('Avaliando como'))
  await until('The card has no Nota', starred)
}

async function fails(play: Play) {
  await click(play, '4 de 5 estrelas')
  await find('[role=button]', TRY_AGAIN)
  await until('The Nota stayed on the card', () => !starred())
}

async function unsees(play: Play) {
  await click(play, 'Não vi')
  await until('The scale stayed open', () => !said('Avaliando como'))
  await find('[role=button]', 'Desfazer')
  await until('The Já vi stayed on the card', () => !stamped())
}

export const Phone = { ...phone, render: () => <Scale /> }

export const TV = { ...tv, render: () => <Scale /> }

/** Seen already, with no Nota: the option is the chosen one. */
export const PhoneSeen = { ...phone, render: () => <Scale seen="seen" /> }

export const TVSeen = { ...tv, render: () => <Scale seen="seen" /> }

export const PhoneRated = { ...phone, render: () => <Scale />, play: rates }

export const TVRated = { ...tv, render: () => <Scale />, play: rates }

/** Not saved: the card is as it was, and she may try again. */
export const PhoneFailed = {
  ...phone,
  render: () => <Scale answers={['failed']} />,
  play: fails,
}

export const TVFailed = {
  ...tv,
  render: () => <Scale answers={['failed']} />,
  play: fails,
}

export const PhoneTriedAgain = {
  ...phone,
  render: () => <Scale answers={['failed', 'saved']} />,
  play: async (play: Play) => {
    await fails(play)
    await click(play, TRY_AGAIN)
    await until('The notice stayed', () => !said(TRY_AGAIN))
    await until('The card has no Nota', starred)
  },
}

export const PhoneUnseen = {
  ...phone,
  render: () => <Scale seen="seen" answers={['saved']} />,
  play: unsees,
}

export const TVUnseen = {
  ...tv,
  render: () => <Scale seen="seen" answers={['saved']} />,
  play: unsees,
}

/** The Desfazer brings the Já visto back. */
export const PhoneUndone = {
  ...phone,
  render: () => <Scale seen="seen" answers={['saved', 'saved']} />,
  play: async (play: Play) => {
    await unsees(play)
    await click(play, 'Desfazer')
    await until('Her Já vi did not come back', stamped)
  },
}

/** An import's Já visto stays: the scale says where it came from. */
export const PhoneSeenElsewhere = {
  ...phone,
  render: () => (
    <Scale
      seen="seen"
      seenElsewhere="Você viu por seu Trakt: isso não sai por aqui."
    />
  ),
}
