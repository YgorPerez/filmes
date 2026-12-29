// What a press shows and keeps before the page answers it (#4426, #4431), in
// the document from its first paint.
//
// A tab takes the look of the current one as she presses it (`data-going`,
// drawn by `ds/tab-bar.tsx`), so it is on the screen before she lets go. Let
// go elsewhere, or turned into a scroll, it gives the look back. Before the
// page hydrates the browser opens the tab's page by itself, and the mark stays
// until it comes; after it, the bar takes the mark off as the tab becomes the
// current one. The click is heard before React, which stops the ones on what
// it has yet to hydrate. The old page forgets the mark as she leaves it, so
// Back never shows it. `aria-current` stays with the page that is open:
// `came-from.ts` reads it as she leaves.
//
// A page that arrives while the mouse is down brings a bar of its own, and the
// browser gives no click to a link that is gone: the same tab gets it.
//
// A title's card shrinks while it is pressed (`data-pressed`), and from the
// click that opens its page it stays so and dims (`data-going`, drawn by
// `ds/finder-card.tsx`, #4754). A scroll, a drag, a long press and a new tab
// give no such click. A card gives it back after 10 s at the latest; the ones
// the router opens are `AppLink`'s.
//
// A page she stops waiting for gives back the tab or the card (#4956). A second
// tab stops the first one's page too, and keeps its mark: its own navigation
// begins right after the first one's error, or she still holds it down.
// Without navigation events a tab uses the same 10 s limit as a card.
//
// A menu pressed before React has its button waits for it, dimmed
// (`aria-busy`), and opens then; whatever she presses next takes its place.
//
// Only the server writes it: the browser has it in the document, and its
// JavaScript leaves it out.

export const EARLY_PRESS_SCRIPT = import.meta.env.SSR
  ? `(function(){var tab,late,menu,card,asked=0;function tabAt(n){return n&&n.closest&&n.closest('nav a[data-tab]')}function cardAt(n){var a=n&&n.closest&&n.closest('a[href]:not([target],[download])');return a&&a.querySelector('.title-card')?a:null}function press(a){if(card)card.removeAttribute('data-pressed');card=a;if(a)a.setAttribute('data-pressed','')}function plain(e){return!(e.button||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)}function mark(l){clearTimeout(late);document.querySelectorAll('[data-going]').forEach(function(o){o.removeAttribute('data-going')});if(l&&l.getAttribute('aria-current')!=='page')l.setAttribute('data-going','')}function forget(){if(menu)menu.removeAttribute('aria-busy');menu=null}function alive(n){return Object.keys(n).some(function(k){return k.indexOf('__reactProps$')===0})}function hold(b){menu=b;b.setAttribute('aria-busy','true');(function look(){if(menu!==b)return;if(alive(b)){forget();b.click()}else if(b.isConnected)requestAnimationFrame(look)})()}addEventListener('pointerdown',function(e){forget();tab=plain(e)&&tabAt(e.target);if(tab)mark(tab);press(plain(e)&&cardAt(e.target)||null)},true);addEventListener('keydown',forget,true);addEventListener('pointercancel',function(){if(tab)mark();tab=null;press()},true);addEventListener('contextmenu',function(){press()},true);addEventListener('dragstart',function(){press()},true);addEventListener('pointerup',function(e){var l=tab,t;tab=null;press();if(!l)return;t=tabAt(document.elementFromPoint(e.clientX,e.clientY));if(!t||t.dataset.tab!==l.dataset.tab)mark();else if(!l.isConnected&&e.pointerType==='mouse')t.click();else late=setTimeout(mark,500)},true);addEventListener('click',function(e){var l=tabAt(e.target)||cardAt(e.target),b=e.target.closest&&e.target.closest('button[aria-haspopup]');if(b&&!alive(b))hold(b);if(!l||!plain(e))return;clearTimeout(late);setTimeout(function(){if(e.defaultPrevented)return;mark(l);if(!window.navigation||cardAt(l))late=setTimeout(mark,10000)})},true);addEventListener('pagehide',function(){press();mark()});if(window.navigation){navigation.addEventListener('navigate',function(){asked++});navigation.addEventListener('navigateerror',function(){var n=asked;setTimeout(function(){if(n===asked&&!tab)mark()})})}})()`
  : ''
