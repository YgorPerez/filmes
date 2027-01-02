import type { ProfileChange } from '@filmes/finder/profile-menu-words'
import { forgetLinks } from '@filmes/finder/forget-links'
import { forgetSiteStarts, forgetStarts } from '@filmes/finder/pending-starts'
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
export function noteProfile(person: string) {
  const kept = openStorage()
  if (!kept) return
  if ((kept.getItem(OPEN) ?? person) !== person) {
    forgetProfile()
    // Not in the tabs that only follow: by then the next profile plays here.
    void forgetStarts(['site', 'shared'], kept)
  }
  kept.setItem(OPEN, person)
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
    const answer = await change(face, pin)
    if ('href' in answer) {
      // They go while this login can still send them, by the profile open now.
      void forgetSiteStarts(
        openStorage() ?? undefined,
        later ? undefined : face.person,
      )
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
 * it is, '' on the picker. */
export function useProfileFollow(person: string) {
  // Before what is in the page renders: a player in it opens with this profile.
  useState(() => noteProfile(person))
  useEffect(() => {
    noteProfile(person)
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
