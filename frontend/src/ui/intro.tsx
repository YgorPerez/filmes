// The Finder intro (#1808, map #1802): the F of `public/brand/mark.svg`
// draws itself over the first page of a browser session (an installed app
// starts a new session at every launch), in under 1.5 s, and never between
// pages. The page renders under it as usual, so nothing waits for it.
//
// It is the root's markup, a few hundred bytes of SVG and an inline script,
// with the motion in CSS (`ui/intro.css`): no animation library, nothing
// loaded. The script runs before the overlay is parsed, so the first paint
// already knows whether to show it: `data-intro` on `<html>` turns it on,
// and a tap, a key or the end of the fade turns it off. Reduced motion
// never turns it on. No sound on the web.

import { MARK_MIDDLE, MARK_SHADE, MARK_STEM, MARK_TOP } from './ds/logo'

export const SEEN_KEY = 'finder-intro'

/** Runs once, synchronously, before the overlay is in the document. Only the
 * server writes it (`early-press-script.ts`). */
const SCRIPT = import.meta.env.SSR
  ? `(function(){var d=document.documentElement;try{if(sessionStorage.getItem('${SEEN_KEY}')||matchMedia('(prefers-reduced-motion: reduce)').matches)return;sessionStorage.setItem('${SEEN_KEY}','1')}catch(e){return}d.setAttribute('data-intro','');function end(e){if(e.type==='animationend'&&e.target.id!=='intro')return;d.removeAttribute('data-intro');['pointerdown','keydown','animationend'].forEach(function(t){removeEventListener(t,end,true)})}['pointerdown','keydown','animationend'].forEach(function(t){addEventListener(t,end,true)})})()`
  : ''

/** The overlay and the script that decides whether it plays. */
export function Intro() {
  return (
    <>
      <script suppressHydrationWarning>{SCRIPT}</script>
      <div id="intro" className="intro" aria-hidden="true">
        <svg viewBox="0 0 16 16" className="intro-mark">
          <path className="intro-stem" d={MARK_STEM} />
          <path className="intro-shade" d={MARK_SHADE} />
          <path className="intro-top" d={MARK_TOP} />
          <path className="intro-middle" d={MARK_MIDDLE} />
        </svg>
      </div>
    </>
  )
}
