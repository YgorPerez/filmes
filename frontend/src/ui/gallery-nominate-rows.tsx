import { AppLink } from '#/ui/app-link'
import {
  newSessionLike,
  type NominationSession,
} from '#/content/gallery-nominate'
import type { GalleryFilm } from '#/platform/gallery'
import { weekdayDate } from './dates'
import { GALLERY } from './gallery.copy'
import { MENU_LABEL, MENU_ROW } from './ds/menu-row'

// The Galeria's Indicação (#567): in a poster's "…" menu, one row per open
// Session where she is a Presente, which nominates the film for it (#506);
// with no open Session, "Nova Sessão com este", the form with the Parecido
// filled (#473), a link that works without the script.

/** What a poster's menu needs for the Indicação. */
export interface NominateMenu {
  readonly sessions: ReadonlyArray<NominationSession>
  /** Nominates it for a Session; none before the script. */
  readonly onNominate?: (session: string) => void
}

/** The menu's rows: a Session each, or "Nova Sessão com este". */
export function NominateRows({
  film,
  sessions,
  onNominate,
}: {
  film: GalleryFilm
  sessions: ReadonlyArray<NominationSession>
  /** Nominates it for a Session; none before the script. */
  onNominate?: (session: string) => void
}) {
  if (sessions.length === 0)
    return (
      <AppLink href={newSessionLike(film.id)} className={MENU_ROW}>
        {GALLERY.newSessionLike}
      </AppLink>
    )
  if (!onNominate) return null
  return (
    <div role="group" aria-labelledby={`indicar-${film.id}`}>
      <p id={`indicar-${film.id}`} className={MENU_LABEL}>
        {GALLERY.nominate}
      </p>
      {sessions.map((session) => (
        <button
          key={session.id}
          type="button"
          onClick={() => onNominate(session.id)}
          className={MENU_ROW}
        >
          {GALLERY.nominateTo(weekdayDate(session.date), session.others)}
        </button>
      ))}
    </div>
  )
}
