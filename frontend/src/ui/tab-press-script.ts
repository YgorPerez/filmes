// The tab she presses before the page hydrates (#4426): the browser opens its
// page by itself, and until that page came the bar still marked the old tab,
// so the press looked lost. The press marks it at once (`data-going`, drawn by
// `ds/tab-bar.tsx`). It hears the click first, since React stops the ones on
// what it has yet to hydrate, and decides after everyone heard it: one the
// router took is prevented, and the router marks the tab itself. The old page
// forgets the mark when Back shows it again as it was left. `aria-current`
// stays with the page that is open: `came-from.ts` reads it as she leaves.

export const TAB_PRESS_SCRIPT = `(function(){function mark(l){document.querySelectorAll('[data-going]').forEach(function(o){o.removeAttribute('data-going')});if(l)l.setAttribute('data-going','')}addEventListener('click',function(e){var l=e.target.closest&&e.target.closest('nav a[data-tab]');if(!l||e.button||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;setTimeout(function(){if(!e.defaultPrevented)mark(l)})},true);addEventListener('pageshow',function(e){if(e.persisted)mark()})})()`
