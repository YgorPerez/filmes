import { VOTES } from './session-votes.copy'
import { SIDE } from './vote-sides'
import type { Cue, Vote } from './vote-swipe'

// What the swipe shows of an answer (#1340): the whole screen in the
// colour of the side the card goes to, and the card's big written stamp,
// so the colour never says it alone. Both read a `Cue` (`vote-swipe.ts`),
// from a drag, a thrown card or anything else that drives them, the
// first-time tutorial included (#1341), with no Voto behind it.

/** How strong the screen's colour gets at the line. */
const TINT = 0.42

/** The screen in the colour of the side the card goes to, stronger with
 * the distance. It sits behind everything in its stacking context (the
 * deck's dialog), so the card and the buttons stay on top of it. Under
 * the finger (`held`) it follows at once; else it fades in and out. */
export function SwipeTint({
  cue,
  held = false,
}: {
  cue: Cue | null
  held?: boolean
}) {
  return (
    <div
      aria-hidden="true"
      data-swipe-tint={cue?.vote ?? ''}
      style={{ opacity: cue ? cue.near * TINT : 0 }}
      className={`pointer-events-none absolute inset-0 -z-10 ${held ? '' : 'transition-opacity duration-(--duration-sheet) ease-house motion-reduce:transition-none'} ${cue ? SIDE[cue.vote].fill : ''}`}
    />
  )
}

/** The written answer on the card: SIM, NÃO, VI E GOSTEI, VI E NÃO
 * GOSTEI, in the side's colour. */
const STAMP_TEXT: Readonly<Record<Vote, string>> = {
  yes: VOTES.stampYes,
  no: VOTES.stampNo,
  never: VOTES.stampNo,
  like: VOTES.stampLike,
  dislike: VOTES.stampDislike,
}

/** Where each stamp goes on the poster: SIM on the left, as the card
 * leaves to the right, NÃO on the right, the two "vi" in the middle,
 * away from the edge the card leaves by. */
const STAMP_PLACE: Readonly<Record<Vote, string>> = {
  yes: 'top-2xl left-2xl',
  no: 'top-2xl right-2xl',
  never: 'top-2xl right-2xl',
  like: 'top-1/3 left-1/2 -translate-x-1/2',
  dislike: 'top-2xl left-1/2 -translate-x-1/2',
}

/** The stamp of the answer the card goes toward, faint where it shows and
 * whole at the line. A stamp the size of the card it marks, read at arm's
 * length (#1238). */
export function SwipeStamp({ vote, near }: Cue) {
  const side = SIDE[vote]
  return (
    <span className={`absolute ${STAMP_PLACE[vote]}`} style={{ opacity: near }}>
      <span
        className={`inline-block rounded-sm px-3 py-1.5 text-title-l font-stretch-condensed uppercase whitespace-nowrap ${side.fill} ${side.on}`}
      >
        {STAMP_TEXT[vote]}
      </span>
    </span>
  )
}
