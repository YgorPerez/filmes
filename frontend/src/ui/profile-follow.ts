import type { ProfileChange } from '@filmes/finder/profile-menu-words'
import { forgetLinks } from '@filmes/finder/forget-links'
import { startsOf, tellStartsBefore } from '@filmes/finder/pending-starts'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { loginBack, signInPath } from '#/content/paths'
import { SEEN_KEY } from './intro'
import { openStorage } from './open-storage'

// Every tab of the browser is in one profile (#3678, spec #3671). Each page of a profile leaves its name here, and a
// tab that finds another loads its page again, as the profile open now. What the last one left on the device goes: its
// pages for the offline reader, its links, its playback starts, and where she was.

const OPEN = 'finder.profile'
const PAGES = 'finder.pages.v1'

/** The browser's storage of this tab, or null where it is refused. */
function tabStorage() {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** Whose profile is open, by slug; '' for nobody's, until she picks. A login
 * begins with none (`/entrar` drops it), and leaves what she came for. */
function noteProfile(person: string, casa = false) {
  const kept = openStorage()
  if (!kept) return
  if ((kept.getItem(OPEN) ?? person) !== person) forgetProfile()
  kept.setItem(OPEN, person)
  // Here, where every way into a profile ends, and not in the tabs that only
  // follow: by then the next one plays in this browser.
  if (person) startsOf(person, kept, casa)
}

/** The page of `person` opens her profile, before what is in it renders: a
 * player in it is hers. `casa`: this browser entered a Casa. */
export function useProfileOpened(person: string | undefined, casa: boolean) {
  const [noted, setNoted] = useState<string>()
  if (person === undefined || person === noted) return
  setNoted(person)
  noteProfile(person, casa)
}

/** What a profile left on this device, for the next one not to find. */
function forgetProfile() {
  const kept = openStorage()
  if (kept) forgetLinks(kept)
  kept?.removeItem(PAGES)
  const tab = tabStorage()
  const seen = tab?.getItem(SEEN_KEY)
  tab?.clear()
  if (seen) tab?.setItem(SEEN_KEY, seen)
}

/** Nothing of the page shows any more, also when Back brings it as it was. */
const hidePage = () => {
  document.documentElement.style.display = 'none'
}

/** `change`, which leaves nothing of this profile behind once it opens
 * another, and tells the other tabs. `later`: the page it leads to opens the
 * profile and tells them (#3679); before it they would find the old one. */
export const leaving =
  <F extends { person: string }>(
    change: (face: F, pin?: string) => Promise<ProfileChange>,
    { later = false } = {},
  ) =>
  async (face: F, pin?: string) => {
    // On a Casa's browser the page it leads to sends them.
    if (!later) await tellStartsBefore(face.person, openStorage() ?? undefined)
    const answer = await change(face, pin)
    if ('href' in answer) {
      if (!later) noteProfile(face.person)
      window.addEventListener('pagehide', hidePage, { once: true })
    }
    return answer
  }

/** Loads this page of `person` again when another profile is open. */
function follow(person: string) {
  const open = openStorage()?.getItem(OPEN) ?? null
  if (open === null || open === person) return
  hidePage()
  forgetProfile()
  window.location.reload()
}

/** Keeps this tab in the profile the browser has open; `person` is whose page
 * it is, '' on the picker. `casa`: on a Casa's browser. */
export function useProfileFollow(person: string, casa = false) {
  useProfileOpened(person, casa)
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    const look = () => follow(person)
    // Another tab changed; this one came back from Back, or from behind. What another tab only cleans up is no change:
    // on the way out of this page, loading it again would drop the page she is going to.
    window.addEventListener(
      'storage',
      ({ key }) => (key === OPEN || key === null) && look(),
      { signal },
    )
    window.addEventListener('pageshow', look, { signal })
    document.addEventListener('visibilitychange', look, { signal })
    // "Esqueci o PIN" goes to Google, and comes back in her own profile.
    document.addEventListener(
      'submit',
      ({ submitter }) => {
        if (submitter?.getAttribute('formaction') === '/auth/pin')
          void tellStartsBefore(undefined, openStorage() ?? undefined)
      },
      { signal },
    )
    return () => stop.abort()
  }, [person])
}

/** On a Casa's browser (#3679), where what takes her own sign-in leads: the
 * login, back to this page when it may. Undefined anywhere else. */
export function useCasaSignIn() {
  const state = useRouter({ warn: false })?.state
  if (!state?.matches[0]?.context.owner?.casa) return undefined
  const { pathname, searchStr } = state.location
  const back = loginBack(pathname + searchStr) ?? loginBack(pathname)
  return back ? signInPath(back) : '/entrar'
}
