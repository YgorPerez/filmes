// The tap-target check a story opts into with `parameters: { tapTargets:
// true }` (#922): after the story runs, each visible link, button, summary
// and switch on the page must have a hit area of at least 44×44 CSS px,
// its own box or the invisible one its `::after` draws around it (the
// `tap-target` utility, a stretched link). One clipped away until it has the
// focus (`SkipLink`) is not there to touch.

const CONTROLS = 'a[href], button:not(:disabled), summary, [role="switch"]'
const MIN = 44
// Subpixel layout: 43.99 is 44.
const SLACK = 0.5

/** The size a pointer can hit: the box, or a larger absolute `::after`. */
function hitSize(element: Element) {
  const box = element.getBoundingClientRect()
  const after = getComputedStyle(element, '::after')
  const drawn = after.content !== 'none' && after.position === 'absolute'
  return {
    width: Math.max(box.width, drawn ? Number.parseFloat(after.width) || 0 : 0),
    height: Math.max(
      box.height,
      drawn ? Number.parseFloat(after.height) || 0 : 0,
    ),
  }
}

/** Whether the element is clipped to nothing, as `sr-only` does it: no pointer
 * hits it, nor its `::after`. */
const clippedAway = (element: Element) =>
  getComputedStyle(element).clipPath === 'inset(50%)'

/** Each control under 44×44, as "text: width×height". */
export function smallTapTargets(root: ParentNode = document.body) {
  return [...root.querySelectorAll(CONTROLS)].flatMap((element) => {
    const box = element.getBoundingClientRect()
    if (box.width === 0 && box.height === 0) return []
    if (clippedAway(element)) return []
    const { width, height } = hitSize(element)
    if (width + SLACK >= MIN && height + SLACK >= MIN) return []
    const name =
      element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''
    return [`${name.slice(0, 40)}: ${Math.round(width)}×${Math.round(height)}`]
  })
}
