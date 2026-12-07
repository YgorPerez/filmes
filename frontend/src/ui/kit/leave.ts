// Leaving the page for another address, the whole page loading, as a
// link does: a film picker whose pick is an address (#924). Apart, so a
// test hears where the page would go.

/** Loads `href`. */
export const leave = (href: string) => window.location.assign(href)
