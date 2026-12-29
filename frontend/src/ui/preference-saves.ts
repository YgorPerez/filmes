import type { PlaybackProfileJson } from '@filmes/engine'
import { deadline, PAGE_LIMIT_MS } from '@filmes/finder/page-read'
import { reportFailure } from '@filmes/finder/failure-report'
import type {
  AnyRouteMatch,
  AnyRouter,
  ParsedLocation,
} from '@tanstack/react-router'
import { useState, useSyncExternalStore } from 'react'
import { readAudioProfile } from '#/content/people'

// The preference saves on their way, for when she leaves the page and comes back before the answer (#4814). A save has
// no deadline (#3166, D18), so the page only waits a while for it, and then opens with what she chose: each save sends
// the whole form, which has to start from her last choices and not from the server's.

/** The page a save was made on, as it was before the save went. Its address
 * may name the person or leave her out (`?pessoa=`). */
export type SavedPage = {
  route: string
  /** Who was logged in. */
  person: string | undefined
  /** Whose preferences it has. */
  whose: string | undefined
}

const whoseOf = (deps: unknown, person: string | undefined) =>
  (deps as { pessoa?: string } | undefined)?.pessoa || person

export function pageOnScreen(router: AnyRouter): SavedPage | undefined {
  const match = router.state.matches.at(-1)
  if (!match) return undefined
  const person: string | undefined = match.context.owner?.person
  return {
    route: match.routeId,
    person,
    whose: whoseOf(match.loaderDeps, person),
  }
}

/** Whether `match` is of `page`, by either address. */
export const isPage = (match: AnyRouteMatch | undefined, page: SavedPage) =>
  match?.routeId === page.route &&
  whoseOf(match.loaderDeps, page.person) === page.whose

const keyOf = ({ route, person, whose }: SavedPage) =>
  JSON.stringify([route, person, whose])

/** The saves without an answer, by page. */
const unanswered = new Map<string, Set<Promise<void>>>()

/** Half of a page's time: the other is for its read. */
export const SAVE_WAIT_MS = PAGE_LIMIT_MS / 2

/** What a page with a form has from the router as it reads. */
type PageRead = {
  route: { id: string }
  context: { owner: { person: string } }
  deps: { pessoa?: string | undefined }
  location: ParsedLocation
}

/** Waits for the page's own saves. No other page waits. */
async function savesAnswered({ route, context, deps }: PageRead) {
  const { person } = context.owner
  const key = keyOf({ route: route.id, person, whose: whoseOf(deps, person) })
  const saves = unanswered.get(key)
  if (!saves) return
  try {
    await deadline(Promise.all(saves), SAVE_WAIT_MS)
  } catch {
    // Only the deadline ends here: a save never rejects. Whoever comes next
    // does not wait for it again.
    if (unanswered.get(key) !== saves) return
    unanswered.delete(key)
    reportFailure({ operation: 'action', code: 'network_timeout' })
  }
}

/** The preferences a page with a form opens with, with the choices the server
 * may not have yet; null when the engine did not give them, which the page
 * says. Read again after a save (`readAgain`), the page is on screen and null
 * is a failure, so it keeps its form. */
export async function readPreferences(page: PageRead) {
  const again = page.location.state.readAgain
  if (!again) await savesAnswered(page)
  const began = answers
  const profile = await readAudioProfile({ data: page.deps.pessoa })
  if (!profile && again) throw new Error('Preferences not read')
  if (!profile) return null
  let drawn = profile
  for (const { person, chosen, answer } of forms.values())
    if (person === profile.person && !(answer && answer <= began))
      drawn = chosen(drawn)
  return drawn
}

/** One of her forms, whichever time and by whichever address it is open. */
export type FormOf = { form: string; person: string }

type FormSave = FormOf & {
  /** The last save, which alone says how the form is. */
  last: symbol
  status: 'saving' | 'saved' | 'failed'
  /** Puts what the form has in the profile a page read. */
  chosen: (profile: PlaybackProfileJson) => PlaybackProfileJson
  /** Which answer said that it was saved. */
  answer?: number
  /** This save and the ones before it are over. */
  done: Promise<void>
}

const forms = new Map<string, FormSave>()
/** How many saves were confirmed: a read that began after one has it. */
let answers = 0
const listeners = new Set<() => void>()

const nameOf = ({ form, person }: FormOf) => JSON.stringify([form, person])

function put(name: string, save: FormSave) {
  forms.set(name, save)
  for (const changed of listeners) changed()
}

/** Sends a save of `of`, made on `page`, in its turn: one on its way at a
 * time, and of those behind it only the last, so that none reaches the server
 * after a newer one. `send` never rejects and says whether it was saved, or
 * null when a newer one came before it went. */
export function queueSave(
  of: FormOf,
  page: SavedPage | undefined,
  chosen: FormSave['chosen'],
  send: (isLatest: () => boolean) => Promise<boolean | null>,
) {
  const name = nameOf(of)
  const last = Symbol('save')
  const isLatest = () => forms.get(name)?.last === last
  const turn = async () => {
    if (!isLatest()) return
    const saved = await send(isLatest)
    if (saved) answers++
    const now = forms.get(name)
    if (saved === null || now?.last !== last) return
    put(
      name,
      saved
        ? { ...now, status: 'saved', answer: answers }
        : { ...now, status: 'failed' },
    )
  }
  const done = (forms.get(name)?.done ?? Promise.resolve()).then(turn)
  put(name, { ...of, last, status: 'saving', chosen, done })
  if (!page) return
  const key = keyOf(page)
  const saves = unanswered.get(key) ?? new Set()
  unanswered.set(key, saves.add(done))
  void done.then(() => {
    saves.delete(done)
    if (!saves.size && unanswered.get(key) === saves) unanswered.delete(key)
  })
}

const listen = (changed: () => void) => {
  listeners.add(changed)
  return () => void listeners.delete(changed)
}

/** How the last save of the form is. One confirmed before the form opened is
 * no news. */
export function useSaveStatus(of: FormOf) {
  const name = nameOf(of)
  const save = useSyncExternalStore(
    listen,
    () => forms.get(name),
    () => undefined,
  )
  const [old] = useState(() => (save?.status === 'saved' ? save.last : null))
  return save && save.last !== old ? save.status : undefined
}
