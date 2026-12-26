// What the app says at the foot of the screen with a way to act on it
// (#3789): a mark that was not saved, and Não vi's Desfazer. `Announcements`
// (announcements.tsx), once at the app's root, draws the one there is.
// Without an action, `toast` is enough.
import { focusedSpot, type Spot } from './question.ts'

/** How long it stays, as the server holds a Não vi. */
export const ANNOUNCED_MS = 10_000

export type Announcement = {
  text: string
  action?: { label: string; press: () => void }
  /** Where the TV's remote goes once it is over. */
  back?: Spot | null
}

/** The one on the screen: two that say the same are still two. */
export type Announced = Announcement & { id: number }

let count = 0
let current: Announced | undefined
const listeners = new Set<() => void>()

function show(next: Announced | undefined) {
  current = next
  for (const listener of listeners) listener()
}

/** Takes the place of the one before it. */
export function announce(announcement: Announcement) {
  const back = announcement.back ?? current?.back ?? focusedSpot()
  show({ ...announcement, back, id: ++count })
}

/** Closes `announcement`, unless a newer one took its place. */
export function closeAnnouncement(announcement: Announced) {
  if (current === announcement) show(undefined)
}

export const openAnnouncement = () => current

export function onAnnouncement(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const NOT_SAVED = 'Não foi possível salvar.'
export const TRY_AGAIN = 'Tentar novamente'

/** How a mark of hers ended. */
export type Told = {
  notice: string
  /** Asks the same again; only when it was not saved. */
  retry?: () => Promise<Told>
  /** The site did not do what she asked, and says why. */
  refused?: boolean
}

/** Says at the foot of the screen what went wrong with a mark of `title`,
 * for a piece that is no longer there to say it. */
export function announceTrouble(
  title: string,
  { notice, retry, refused }: Told,
  back?: Spot | null,
) {
  if (retry)
    announce({
      text: `${title}: não foi possível salvar.`,
      back,
      action: {
        label: TRY_AGAIN,
        press: () =>
          void retry().then((told) => announceTrouble(title, told, back)),
      },
    })
  else if (refused) announce({ text: notice, back })
}
