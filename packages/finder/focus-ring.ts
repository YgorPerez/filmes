/** Gives the ring to the TV's native outline (`FocusOutline`), which follows the
 * remote whatever JavaScript is doing: painted here too, two pieces wore it
 * while JavaScript caught up (#3327). */
export const NATIVE_RING = 'tv:focus:border-transparent'

/** The ring of what holds the focus: 3px that only the focus paints. */
export const RING = `border-[3px] border-transparent focus:border-fg ${NATIVE_RING}`
